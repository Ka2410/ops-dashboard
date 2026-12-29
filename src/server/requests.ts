import 'server-only'
import { z } from 'zod'
import { STATUSES } from '@/shared/types'
import { HttpError } from './http'
import { store } from './store'
import { publish } from './bus'

const querySchema = z.object({
  q: z.string().trim().max(100).default(''),
  status: z.enum(STATUSES).optional(),
  sort: z.enum(['createdAt', 'updatedAt', 'customerName', 'status']).default('createdAt'),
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
    .sort((a, b) => a[sort].localeCompare(b[sort]) * (order === 'asc' ? 1 : -1) || a.id.localeCompare(b.id))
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
export function cancelRequest(id: string) {
  const r = getRequest(id)
  if (r.status !== 'pending') throw new HttpError(409, 'REQUEST_NOT_PENDING', `Request is already ${r.status}`)
  const now = new Date().toISOString()
  const next = { ...r, status: 'cancelled' as const, cancelledAt: now, updatedAt: now, version: r.version + 1 }
  store().requests.set(id, next)
  publish('request.updated', next)
  return next
}

const haversineKm = (a: { lat: number; lng: number }, b: { lat: number; lng: number }) => {
  const R = 6371, dLat = (b.lat - a.lat) * Math.PI / 180, dLng = (b.lng - a.lng) * Math.PI / 180
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * Math.PI / 180) * Math.cos(b.lat * Math.PI / 180) * Math.sin(dLng / 2) ** 2
  return 2 * R * Math.asin(Math.sqrt(h))
}

// Admin-only (enforced in route). Assigns nearest available, non-stale
// provider to a pending request; atomic check-and-set in one process.
export function assignNearest(id: string) {
  const r = getRequest(id)
  if (r.status !== 'pending') throw new HttpError(409, 'REQUEST_NOT_PENDING', `Request is already ${r.status}`)
  const freshAfter = Date.now() - 20_000
  const candidates = [...store().providers.values()]
    .filter((p) => p.status === 'available' && Date.parse(p.lastLocationAt) >= freshAfter)
    .sort((a, b) => haversineKm(a.location, r.pickup) - haversineKm(b.location, r.pickup))
  const provider = candidates[0]
  if (!provider) throw new HttpError(409, 'NO_PROVIDER_AVAILABLE', 'No available provider right now')
  const now = new Date().toISOString()
  const next = { ...r, status: 'accepted' as const, acceptedAt: now, updatedAt: now,
    provider: { id: provider.id, name: provider.name }, version: r.version + 1 }
  store().requests.set(id, next)
  const busy = { ...provider, status: 'busy' as const, phase: 'to-pickup' as const, activeRequestId: id, version: provider.version + 1 }
  store().providers.set(provider.id, busy)
  publish('request.updated', next)
  publish('provider.updated', busy)
  return next
}
