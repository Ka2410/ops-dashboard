import { SERVICE_ZONES } from '@/server/store'
import 'server-only'
import { z } from 'zod'
import { STATUSES } from '@/shared/types'
import { HttpError } from './http'
import { logAudit, store } from './store'
import { batchCompatible, etaRange, haversineKm as havKm, pendingPriority, priceRequest, rankProviders } from '@/shared/logic'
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

const createSchema = z.object({
  customerName: z.string().trim().min(2).max(80),
  pickup: z.object({ lat: z.number().min(29.9).max(30.2), lng: z.number().min(31.1).max(31.4) }),
  destination: z.object({ lat: z.number().min(29.9).max(30.2), lng: z.number().min(31.1).max(31.4) }),
})
/** Merchant/customer creates a shipment: priced, zoned, pending for dispatch. */
export function createRequest(body: unknown, actor = 'admin@example.com') {
  const parsed = createSchema.safeParse(body)
  if (!parsed.success) throw new HttpError(400, 'INVALID_BODY', 'Customer name and Cairo pickup/destination coordinates are required')
  const ids = [...store().requests.keys()].map((id) => Number(id.replace(/\D/g, '')))
  const now = new Date().toISOString()
  const pr = priceRequest(parsed.data, SERVICE_ZONES)
  const request = { id: `REQ-${Math.max(1000, ...ids) + 1}`, ...parsed.data, provider: null,
    status: 'pending' as const, createdAt: now, updatedAt: now, acceptedAt: null, pickedUpAt: null,
    completedAt: null, cancelledAt: null, version: 1,
    priceEgp: pr.priceEgp, zone: pr.zone, outOfZone: pr.outOfZone }
  store().requests.set(request.id, request)
  publish('request.updated', request)
  logAudit(actor, 'create', request.id, `Created pending request for ${request.customerName} (${pr.zone}, EGP ${pr.priceEgp})`)
  return request
}

export const SLA_MINUTES = 30
export function summary() {
  const counts = { pending: 0, accepted: 0, completed: 0, cancelled: 0, slaBreaches: 0 }
  const now = Date.now()
  const cutoff = now - SLA_MINUTES * 60_000
  const startOfDay = new Date(); startOfDay.setHours(0, 0, 0, 0)
  let waitingTotal = 0, deliveriesToday = 0
  for (const r of store().requests.values()) {
    counts[r.status]++
    if (r.status === 'pending') {
      waitingTotal += (now - Date.parse(r.createdAt)) / 60_000
      if (Date.parse(r.createdAt) < cutoff) counts.slaBreaches++
    }
    if (r.status === 'completed' && r.completedAt && Date.parse(r.completedAt) >= startOfDay.getTime()) deliveriesToday++
  }
  return {
    ...counts,
    deliveriesToday,
    avgWaitingMinutes: counts.pending ? Math.round(waitingTotal / counts.pending) : 0,
    // Share of decided/queued work not currently breaching the SLA.
    slaCompliancePct: Math.max(0, Math.round(100 * (1 - counts.slaBreaches / Math.max(1, counts.pending + counts.completed)))),
  }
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

// Admin-only (enforced in route). Score-based dispatch: distance, ETA,
// load and deliveries-today fairness; reason is stored and audited.
export function deliveriesOf(providerId: string) {
  // deliveriesToday is the single counter (seeded, incremented on delivery);
  // adding completed rows again would double-count fairness and reports.
  return store().providers.get(providerId)?.deliveriesToday ?? 0
}
export function assignNearest(id: string, actor = 'admin@example.com') {
  const r = getRequest(id)
  if (r.status !== 'pending') throw new HttpError(409, 'REQUEST_NOT_PENDING', `Request is already ${r.status}`)
  const freshAfter = Date.now() - 20_000
  const candidates = [...store().providers.values()]
    .filter((p) => p.status === 'available' && Date.parse(p.lastLocationAt) >= freshAfter)
  const best = rankProviders(candidates, r, deliveriesOf)[0]
  if (!best) throw new HttpError(409, 'NO_PROVIDER_AVAILABLE', 'All couriers are busy right now — auto-dispatch assigns the next free courier')
  const provider = best.provider
  const now = new Date().toISOString()
  const eta = etaRange(best.distanceKm + havKm(r.pickup, r.destination))
  const pr = priceRequest(r, SERVICE_ZONES)
  // Same trip batching as auto-dispatch: a nearby pending request rides
  // along as ordered stop 2, so manual and auto dispatch stay coherent.
  const mate = [...store().requests.values()]
    .filter((x) => x.status === 'pending' && x.id !== id && batchCompatible(r, x))
    .sort((a, b) => pendingPriority(a, b))[0]
  const batchId = mate ? `BATCH-${id.slice(4)}` : null
  const next = { ...r, status: 'accepted' as const, acceptedAt: now, updatedAt: now,
    provider: { id: provider.id, name: provider.name }, version: r.version + 1,
    dispatchReason: `Best score: ${best.reason}`, batchId, batchStop: mate ? 1 : null,
    ...eta, priceEgp: pr.priceEgp, zone: pr.zone, outOfZone: pr.outOfZone }
  store().requests.set(id, next)
  publish('request.updated', next)
  if (mate) {
    const mateNext = { ...mate, status: 'accepted' as const, acceptedAt: now, updatedAt: now,
      provider: { id: provider.id, name: provider.name }, version: mate.version + 1,
      batchId, batchStop: 2,
      dispatchReason: `Batched with ${id}: nearby pickup and destination, stop 2`,
      ...etaRange(best.distanceKm + havKm(r.pickup, r.destination) + havKm(mate.pickup, mate.destination)) }
    store().requests.set(mate.id, mateNext)
    publish('request.updated', mateNext)
    logAudit(actor, 'batch', mate.id, `Batched with ${id} on ${provider.name} (stop 2)`)
  }
  const busy = { ...provider, status: 'busy' as const, phase: 'to-pickup' as const, activeRequestId: id,
    batchRequestIds: mate ? [mate.id] : [], version: provider.version + 1 }
  store().providers.set(provider.id, busy)
  publish('provider.updated', busy)
  logAudit(actor, 'assign', id, `Assigned to ${provider.name} — ${best.reason}`)
  return next
}

// Admin-only transfer of an accepted shipment (e.g. courier went stale).
// A batched trip moves as one group: transferring only the active stop
// would orphan stop 2 on a courier who no longer owns it.
export function reassignRequest(id: string, actor = 'admin@example.com') {
  const r = getRequest(id)
  if (r.status !== 'accepted' || !r.provider) throw new HttpError(409, 'REQUEST_NOT_ACCEPTED', 'Only an accepted request can be reassigned')
  const old = store().providers.get(r.provider.id)
  const group = [...store().requests.values()]
    .filter((x) => x.status === 'accepted' && x.provider?.id === r.provider!.id &&
      (x.id === id || x.id === old?.activeRequestId || (old?.batchRequestIds ?? []).includes(x.id)))
    .sort((a, b) => (a.batchStop ?? 1) - (b.batchStop ?? 1))
  const active = group.find((x) => x.id === old?.activeRequestId) ?? r
  const freshAfter = Date.now() - 20_000
  const candidates = [...store().providers.values()]
    .filter((p) => p.status === 'available' && p.id !== r.provider!.id && Date.parse(p.lastLocationAt) >= freshAfter)
  const best = rankProviders(candidates, active, deliveriesOf)[0]
  if (!best) throw new HttpError(409, 'NO_PROVIDER_AVAILABLE', 'All couriers are busy right now — no replacement available yet')
  const now = new Date().toISOString()
  const phase = active.pickedUpAt ? 'delivering' as const : 'to-pickup' as const
  let result = r
  for (const item of group) {
    const next = { ...item, provider: { id: best.provider.id, name: best.provider.name }, updatedAt: now,
      version: item.version + 1,
      dispatchReason: item.id === active.id
        ? `Reassigned from ${r.provider.name}: ${best.reason}`
        : `Batched trip transferred with ${active.id} to ${best.provider.name}`,
      ...(item.id === active.id ? etaRange(best.distanceKm + havKm(item.pickup, item.destination)) : {}) }
    store().requests.set(item.id, next)
    publish('request.updated', next)
    if (item.id === id) result = next
  }
  if (old) {
    // Freed courier goes offline to recover; the simulator brings it back
    // available after a delay and never dispatches an offline provider.
    const freed = { ...old, status: 'offline' as const, phase: 'offline' as const, activeRequestId: null,
      batchRequestIds: [], version: old.version + 1 }
    store().providers.set(old.id, freed); publish('provider.updated', freed)
  }
  const busy = { ...best.provider, status: 'busy' as const, phase, activeRequestId: active.id,
    // Picked-up parcel hands over at the old courier's location.
    location: active.pickedUpAt && old ? { ...old.location } : best.provider.location,
    batchRequestIds: group.filter((x) => x.id !== active.id).map((x) => x.id),
    version: best.provider.version + 1 }
  store().providers.set(busy.id, busy)
  publish('provider.updated', busy)
  logAudit(actor, 'reassign', id,
    `Transferred ${group.map((x) => x.id).join(' + ')} ${r.provider.name} → ${best.provider.name} — ${best.reason}`)
  return result
}
