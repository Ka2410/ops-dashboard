import { SERVICE_ZONES } from '@/server/store'
import 'server-only'
import { z } from 'zod'
import { STATUSES } from '@/shared/types'
import { HttpError } from './http'
import { logAudit, store } from './store'
import { etaRange, haversineKm as havKm, pendingPriority, priceRequest, rankProviders } from '@/shared/logic'
import { publish } from './bus'

const querySchema = z.object({
  q: z.string().trim().max(100).default(''),
  status: z.enum(STATUSES).optional(),
  sort: z.enum(['createdAt', 'updatedAt', 'customerName', 'status', 'priority']).default('createdAt'),
  order: z.enum(['asc', 'desc']).default('desc'),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(50).default(10),
})

export function listRequests(params: URLSearchParams) {
  const parsed = querySchema.safeParse(Object.fromEntries(params))
  if (!parsed.success) throw new HttpError(400, 'INVALID_QUERY', 'Invalid query parameters')
  const { q, status, sort, order, page, pageSize } = parsed.data
  const needle = q.toLowerCase()
  const rows = [...store().requests.values()]
    .filter((r) => !status || r.status === status)
    .filter((r) => [r.id, r.customerName, r.provider?.name ?? ''].some((v) => v.toLowerCase().includes(needle)))
    .sort((a, b) => sort === 'priority'
      ? (a.status === 'pending' && b.status === 'pending' ? pendingPriority(a, b)
        : a.status === 'pending' ? -1 : b.status === 'pending' ? 1
        : b.createdAt.localeCompare(a.createdAt))
      : a[sort].localeCompare(b[sort]) * (order === 'asc' ? 1 : -1) || a.id.localeCompare(b.id))
  return {
    data: rows.slice((page - 1) * pageSize, page * pageSize),
    meta: { page, pageSize, total: rows.length, totalPages: Math.max(1, Math.ceil(rows.length / pageSize)) },
  }
}

export const SLA_MINUTES = 30
export function summary() {
  const counts = { pending: 0, accepted: 0, completed: 0, cancelled: 0, slaBreaches: 0 }
  const cutoff = Date.now() - SLA_MINUTES * 60_000
  for (const r of store().requests.values()) {
    counts[r.status]++
    if (r.status === 'pending' && Date.parse(r.createdAt) < cutoff) counts.slaBreaches++
  }
  return counts
}

export function getRequest(id: string) {
  const r = store().requests.get(id)
  if (!r) throw new HttpError(404, 'REQUEST_NOT_FOUND', 'Request not found')
  return r
}

// synchronous check-and-set: atomic within one Node process
export function cancelRequest(id: string, actor = 'admin@example.com') {
  const r = getRequest(id)
  if (r.status !== 'pending') throw new HttpError(409, 'REQUEST_NOT_PENDING', `Request is already ${r.status}`)
  const now = new Date().toISOString()
  const next = { ...r, status: 'cancelled' as const, cancelledAt: now, updatedAt: now, version: r.version + 1 }
  store().requests.set(id, next)
  publish('request.updated', next)
  logAudit(actor, 'cancel', id, `Cancelled pending request for ${r.customerName}`)
  return next
}

const haversineKm = (a: { lat: number; lng: number }, b: { lat: number; lng: number }) => {
  const R = 6371, dLat = (b.lat - a.lat) * Math.PI / 180, dLng = (b.lng - a.lng) * Math.PI / 180
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * Math.PI / 180) * Math.cos(b.lat * Math.PI / 180) * Math.sin(dLng / 2) ** 2
  return 2 * R * Math.asin(Math.sqrt(h))
}

// Admin-only (enforced in route). Score-based dispatch: distance, ETA,
// load and deliveries-today fairness; reason is stored and audited.
export function deliveriesOf(providerId: string) {
  return [...store().requests.values()].filter((r) => r.status === 'completed' && r.provider?.id === providerId).length
    + (store().providers.get(providerId)?.deliveriesToday ?? 0)
}
export function assignNearest(id: string, actor = 'admin@example.com') {
  const r = getRequest(id)
  if (r.status !== 'pending') throw new HttpError(409, 'REQUEST_NOT_PENDING', `Request is already ${r.status}`)
  const freshAfter = Date.now() - 20_000
  const candidates = [...store().providers.values()]
    .filter((p) => p.status === 'available' && Date.parse(p.lastLocationAt) >= freshAfter)
  const best = rankProviders(candidates, r, deliveriesOf)[0]
  if (!best) throw new HttpError(409, 'NO_PROVIDER_AVAILABLE', 'No available provider right now')
  const provider = best.provider
  const now = new Date().toISOString()
  const eta = etaRange(best.distanceKm + havKm(r.pickup, r.destination))
  const pr = priceRequest(r, SERVICE_ZONES)
  const next = { ...r, status: 'accepted' as const, acceptedAt: now, updatedAt: now,
    provider: { id: provider.id, name: provider.name }, version: r.version + 1,
    dispatchReason: `Best score: ${best.reason}`, ...eta, priceEgp: pr.priceEgp, zone: pr.zone, outOfZone: pr.outOfZone }
  store().requests.set(id, next)
  const busy = { ...provider, status: 'busy' as const, phase: 'to-pickup' as const, activeRequestId: id, version: provider.version + 1 }
  store().providers.set(provider.id, busy)
  publish('request.updated', next)
  publish('provider.updated', busy)
  logAudit(actor, 'assign', id, `Assigned to ${provider.name} — ${best.reason}`)
  return next
}

// Admin-only transfer of an accepted shipment (e.g. courier went stale).
export function reassignRequest(id: string, actor = 'admin@example.com') {
  const r = getRequest(id)
  if (r.status !== 'accepted' || !r.provider) throw new HttpError(409, 'REQUEST_NOT_ACCEPTED', 'Only an accepted request can be reassigned')
  const freshAfter = Date.now() - 20_000
  const candidates = [...store().providers.values()]
    .filter((p) => p.status === 'available' && p.id !== r.provider!.id && Date.parse(p.lastLocationAt) >= freshAfter)
  const best = rankProviders(candidates, r, deliveriesOf)[0]
  if (!best) throw new HttpError(409, 'NO_PROVIDER_AVAILABLE', 'No available replacement provider right now')
  const old = store().providers.get(r.provider.id)
  const now = new Date().toISOString()
  const phase = r.pickedUpAt ? 'delivering' as const : 'to-pickup' as const
  const next = { ...r, provider: { id: best.provider.id, name: best.provider.name }, updatedAt: now,
    version: r.version + 1, dispatchReason: `Reassigned from ${r.provider.name}: ${best.reason}`,
    ...etaRange(best.distanceKm + havKm(r.pickup, r.destination)) }
  store().requests.set(id, next)
  if (old) {
    const freed = { ...old, status: 'offline' as const, phase: 'offline' as const, activeRequestId: null,
      batchRequestIds: (old.batchRequestIds ?? []).filter((x) => x !== id), version: old.version + 1 }
    store().providers.set(old.id, freed); publish('provider.updated', freed)
  }
  const busy = { ...best.provider, status: 'busy' as const, phase, activeRequestId: id, version: best.provider.version + 1 }
  store().providers.set(busy.id, busy)
  publish('request.updated', next); publish('provider.updated', busy)
  logAudit(actor, 'reassign', id, `Transferred ${r.provider.name} → ${best.provider.name} — ${best.reason}`)
  return next
}
