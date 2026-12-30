import { SERVICE_ZONES } from '@/server/store'
import 'server-only'
import { z } from 'zod'
import { STATUSES } from '@/shared/types'
import { HttpError } from './http'
import { logAudit, store, worldContext, worldNowIso, worldNowMs, type JournalAction } from './store'
import { etaRange, haversineKm as havKm, pendingPriority, priceRequest, rankProviders } from '@/shared/logic'
import { publish } from './bus'

/** Record a manual action so every instance replays it at the same tick. */
function record(type: JournalAction['type'], id: string, actor: string, body?: unknown) {
  const ctx = worldContext.getStore()
  if (!ctx || ctx.replaying) return
  ctx.journal.push({ tick: ctx.tick, type, id, actor, body, anchorMs: ctx.anchorMs })
  ctx.journal = ctx.journal.slice(-120); ctx.dirty = true
}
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
    meta: { page, pageSize, total: rows.length, totalPages: Math.max(1, Math.ceil(rows.length / pageSize)), snapshotTick: worldContext.getStore()?.snapshotTick ?? worldContext.getStore()?.tick ?? 0 },
  }
}

const createSchema = z.object({
  customerName: z.string().trim().min(2).max(80),
  pickup: z.object({ lat: z.number().min(29.9).max(30.2), lng: z.number().min(31.1).max(31.4) }),
  destination: z.object({ lat: z.number().min(29.9).max(30.2), lng: z.number().min(31.1).max(31.4) }),
})
/** Merchant/customer creates a shipment: priced, zoned, pending for dispatch. */
export function createRequest(body: unknown, actor = 'admin@example.com') {
  const forcedId = (body as { forcedId?: string } | null)?.forcedId
  const parsed = createSchema.safeParse(body)
  if (!parsed.success) throw new HttpError(400, 'INVALID_BODY', 'Customer name and Cairo pickup/destination coordinates are required')
  const ids = [...store().requests.keys()].map((id) => Number(id.replace(/\D/g, '')))
  const now = worldNowIso()
  const pr = priceRequest(parsed.data, SERVICE_ZONES)
  const request = { id: forcedId ?? `REQ-M${worldContext.getStore()?.tick ?? 0}-${Math.max(1000, ...ids) + 1}`, ...parsed.data, provider: null,
    status: 'pending' as const, createdAt: now, updatedAt: now, acceptedAt: null, pickedUpAt: null,
    completedAt: null, cancelledAt: null, version: 1,
    priceEgp: pr.priceEgp, zone: pr.zone, outOfZone: pr.outOfZone }
  store().requests.set(request.id, request)
  record('create', request.id, actor, { ...parsed.data, forcedId: request.id })
  publish('request.updated', request)
  logAudit(actor, 'create', request.id, `Created pending request for ${request.customerName} (${pr.zone}, EGP ${pr.priceEgp})`, { customerName: request.customerName, before: '—', after: 'pending' })
  return request
}

export const SLA_MINUTES = 30
export function summary() {
  const counts = { pending: 0, accepted: 0, completed: 0, cancelled: 0, slaBreaches: 0 }
  const now = worldNowMs()
  const cutoff = now - SLA_MINUTES * 60_000
  const startOfDay = new Date(Math.floor(now / 86_400_000) * 86_400_000)
  let waitingTotal = 0, deliveriesToday = 0
  for (const r of store().requests.values()) {
    counts[r.status]++
    if (r.status === 'pending') {
      waitingTotal += (now - Date.parse(r.createdAt)) / 60_000
      if (Date.parse(r.createdAt) < cutoff) counts.slaBreaches++
    }
    void startOfDay
  }
  deliveriesToday = counts.completed // same snapshot: KPI == completed == sum(provider deliveries)
  const providers = [...store().providers.values()]
  return {
    ...counts,
    deliveriesToday,
    busyProviders: providers.filter((p) => p.status === 'busy').length,
    availableProviders: providers.filter((p) => p.status === 'available').length,
    acceptedShipments: counts.accepted,
    providerDeliveriesToday: providers.reduce((n, p) => n + (p.deliveriesToday ?? 0), 0),
    tick: worldContext.getStore()?.snapshotTick ?? worldContext.getStore()?.tick ?? 0,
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
  const now = worldNowIso()
  const next = { ...r, status: 'cancelled' as const, cancelledAt: now, updatedAt: now, version: r.version + 1 }
  store().requests.set(id, next)
  record('cancel', id, actor)
  publish('request.updated', next)
  logAudit(actor, 'cancel', id, `Cancelled pending request for ${r.customerName}`, { customerName: r.customerName, before: 'pending', after: 'cancelled' })
  return next
}

// Admin-only (enforced in route). Score-based dispatch: distance, ETA,
// and current load only; reason is stored and audited. Deliveries-today
// stays a report/scorecard stat and never affects who gets an order.
export function assignNearest(id: string, actor = 'admin@example.com') {
  const r = getRequest(id)
  if (r.status !== 'pending') throw new HttpError(409, 'REQUEST_NOT_PENDING', `Request is already ${r.status}`)
  const freshAfter = worldNowMs() - 20_000
  // Eligible: a fresh available courier, or — when none is free, which is
  // the normal state because auto-dispatch takes free couriers instantly —
  // a fresh busy courier with batch capacity, as ordered stop 2. The old
  // false success was not batching itself: the journal cookie was dropped
  // by the browser, so the accepted stop-2 reverted to pending. Compact
  // journal + replay verification (http.ts) now guarantee the effect.
  const fresh = [...store().providers.values()].filter((p) => Date.parse(p.lastLocationAt) >= freshAfter)
  const best = rankProviders(fresh.filter((p) => p.status === 'available' && p.phase === 'available' && !p.activeRequestId), r)[0] ??
    rankProviders(fresh.filter((p) => p.status === 'busy' && p.activeRequestId && !(p.batchRequestIds?.length) &&
      store().requests.get(p.activeRequestId)?.status === 'accepted'), r)[0]
  if (!best) throw new HttpError(409, 'NO_PROVIDER_AVAILABLE',
    'No courier can take this right now — every courier is busy with a full trip or offline. The request stays pending and auto-dispatch assigns the next courier who frees up.')
  const asBatchStop = best.provider.status === 'busy'
  const provider = best.provider
  const now = worldNowIso()
  const eta = etaRange(best.distanceKm + havKm(r.pickup, r.destination))
  const pr = priceRequest(r, SERVICE_ZONES)
  const next = { ...r, status: 'accepted' as const, acceptedAt: now, updatedAt: now,
    provider: { id: provider.id, name: provider.name }, version: r.version + 1,
    dispatchReason: asBatchStop ? `Batched as stop 2 on busy courier ${provider.name} (after ${provider.activeRequestId}): ${best.reason}` : `Best score: ${best.reason}`,
    batchId: asBatchStop ? `BATCH-${provider.activeRequestId?.slice(4)}` : null, batchStop: asBatchStop ? 2 : null,
    ...eta, priceEgp: pr.priceEgp, zone: pr.zone, outOfZone: pr.outOfZone }
  store().requests.set(id, next)
  publish('request.updated', next)
  const busy = asBatchStop
    ? { ...provider, batchRequestIds: [id], lastLocationAt: now, version: provider.version + 1 }
    : { ...provider, status: 'busy' as const, phase: 'to-pickup' as const, activeRequestId: id,
        batchRequestIds: [], lastLocationAt: now, version: provider.version + 1 }
  store().providers.set(provider.id, busy)
  publish('provider.updated', busy)
  record('assign', id, actor)
  logAudit(actor, 'assign', id, `Assigned to ${provider.name} — ${best.reason}`, { providerId: provider.id, providerName: provider.name, customerName: r.customerName, before: 'pending · unassigned', after: `accepted · ${provider.name}${asBatchStop ? ' (stop 2)' : ''}`, score: Math.round(best.score * 10) / 10, reason: best.reason })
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
  const freshAfter = worldNowMs() - 20_000
  const fresh = [...store().providers.values()]
    .filter((p) => p.id !== r.provider!.id && Date.parse(p.lastLocationAt) >= freshAfter)
  const best = rankProviders(fresh.filter((p) => p.status === 'available' && p.phase === 'available' && !p.activeRequestId), active)[0] ??
    (group.length === 1
      ? rankProviders(fresh.filter((p) => p.status === 'busy' && p.activeRequestId && !(p.batchRequestIds?.length) &&
          store().requests.get(p.activeRequestId)?.status === 'accepted'), active)[0]
      : undefined)
  const asBatchStop = best?.provider.status === 'busy'
  if (!best) throw new HttpError(409, 'NO_PROVIDER_AVAILABLE',
    'No courier can take this right now — every courier is busy with a full trip or offline, so there is no replacement yet. The shipment stays with its current courier.')
  const now = worldNowIso()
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
  const busy = asBatchStop
    ? { ...best.provider, batchRequestIds: [active.id], lastLocationAt: now, version: best.provider.version + 1 }
    : { ...best.provider, status: 'busy' as const, phase, activeRequestId: active.id,
    // Picked-up parcel hands over at the old courier's location.
    location: active.pickedUpAt && old ? { ...old.location } : best.provider.location,
        batchRequestIds: group.filter((x) => x.id !== active.id).map((x) => x.id),
        lastLocationAt: now, version: best.provider.version + 1 }
  store().providers.set(busy.id, busy)
  publish('provider.updated', busy)
  record('reassign', id, actor)
  logAudit(actor, 'reassign', id,
    `Transferred ${group.map((x) => x.id).join(' + ')} ${r.provider.name} → ${best.provider.name} — ${best.reason}`,
    { providerId: best.provider.id, providerName: best.provider.name, fromProviderId: r.provider.id, fromProviderName: r.provider.name, customerName: r.customerName, before: `accepted · ${r.provider.name}`, after: `accepted · ${best.provider.name}`, score: Math.round(best.score * 10) / 10, reason: best.reason })
  return result
}

/** Replay one journaled manual action; failures are no-ops (the world may
 * have legitimately moved on, and stability beats forcing stale intent). */
export function applyJournalAction(a: JournalAction) {
  try {
    if (a.type === 'cancel' && a.id) cancelRequest(a.id, a.actor)
    else if (a.type === 'assign' && a.id) assignNearest(a.id, a.actor)
    else if (a.type === 'reassign' && a.id) reassignRequest(a.id, a.actor)
    else if (a.type === 'create') createRequest(a.body, a.actor)
    // Legacy 'audit' journal entries are never replayed: they are not
    // operational events and polluted the log with foreign-world IDs.
  } catch { /* stale intent: world already coherent without it */ }
}
