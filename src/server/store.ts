import 'server-only'
import { AsyncLocalStorage } from 'node:async_hooks'
import type { AuditEntry, AuditMeta, Coords, Provider, RequestStatus, ServiceRequest } from '@/shared/types'
import { DEFAULT_ZONES, etaRange, haversineKm, priceRequest } from '@/shared/logic'

export type Store = { epoch: string; requests: Map<string, ServiceRequest>; providers: Map<string, Provider>; audit: AuditEntry[]; auditSeq: number; nowMs: number }
/** Fixed company identity + service zones (code defaults). */
export const COMPANY_NAME = 'OpsBoard Logistics'
export const SERVICE_ZONES = DEFAULT_ZONES
const NAMES = ['Omar', 'Mona', 'Youssef', 'Salma', 'Karim', 'Nour', 'Hana', 'Tarek', 'Laila', 'Adel']

// Deterministic 6x6 grid spread across Cairo (lat ~30.00-30.11, lng
// ~31.20-31.32) with jitter, so requests/providers are distributed over the
// whole map instead of clustering. Permuted so neighbours in time are far apart.
function scatter(seed: number): Coords {
  const frac = (n: number) => n - Math.floor(n)
  const cell = (seed * 11) % 36
  const row = Math.floor(cell / 6)
  const col = cell % 6
  return {
    lat: 30.008 + row * 0.019 + (frac(Math.sin(seed * 127.1) * 43758.5453) - 0.5) * 0.009,
    lng: 31.202 + col * 0.022 + (frac(Math.sin(seed * 311.7) * 12543.1234) - 0.5) * 0.010,
  }
}
const clampLat = (v: number) => Math.min(30.125, Math.max(29.985, v))
const clampLng = (v: number) => Math.min(31.33, Math.max(31.185, v))

// Newest-first status sequence: statuses interleave by request time instead of
// grouping. Recent work is mostly pending/accepted; older work is mostly
// completed/cancelled, still mixed. Counts: 12 pending, 8 accepted,
// 10 completed, 6 cancelled (36 total). The oldest request stays pending
// (one just past the 30 min SLA, so the breach state is visible).
const NEWEST_FIRST: RequestStatus[] = [
  'pending', 'accepted', 'pending', 'completed', 'pending', 'accepted',
  'pending', 'cancelled', 'pending', 'accepted', 'completed', 'pending',
  'accepted', 'pending', 'completed', 'cancelled', 'accepted', 'pending',
  'completed', 'accepted', 'cancelled', 'completed', 'pending', 'completed',
  'completed', 'cancelled', 'pending', 'completed', 'accepted', 'cancelled',
  'completed', 'pending', 'completed', 'cancelled', 'accepted', 'pending',
]

/** Deterministic seed anchored to a fixed instant: every serverless
 * instance that seeds for the same anchor builds the identical world. */
export function seedAt(anchorMs: number): Store {
  const now = anchorMs
  const iso = (minutesAgo: number) => new Date(now - minutesAgo * 60_000).toISOString()

  const providers: Provider[] = NAMES.map((name, i) => ({
    id: `PRV-${i + 1}`,
    name: `${name} Transport`,
    // 8 busy (one accepted job each), 2 available; PRV-10 goes stale (simulator skips it)
    status: i < 8 ? 'busy' : i === 9 ? 'offline' : 'available',
    phase: i < 4 ? 'to-pickup' as const : i < 8 ? 'delivering' as const : i === 9 ? 'offline' as const : 'available' as const,
    activeRequestId: null,
    location: scatter(i + 3),
    lastLocationAt: iso(0),
    version: 1, deliveriesToday: 0, rating: 4.5 + (i % 5) / 10, batchRequestIds: [],
  }))

  // Created times by status, so the seed is operationally believable:
  // pending work is recent (minutes, one just past SLA), accepted is
  // in-flight, completed/cancelled are today's history. Pending requests
  // waiting for hours beside free couriers would contradict the logic.
  const counters: Record<RequestStatus, number> = { pending: 0, accepted: 0, completed: 0, cancelled: 0 }
  const minutesAgo = NEWEST_FIRST.map((status) => {
    const n = counters[status]++
    return status === 'pending' ? (n < 11 ? 3 + n * 2 : 32) // one visible SLA breach, rest believable
      : status === 'accepted' ? 14 + n * 7
      : status === 'completed' ? 70 + n * 38
      : 95 + n * 52
  })

  let acceptedIdx = 0
  const newestFirst = NEWEST_FIRST.map((status, i) => {
    const createdAgo = minutesAgo[i]
    const pickup = scatter(i + 21)
    // Destination 2.5-5 km away in a rotating direction, so road routes vary.
    const angle = ((i * 137) % 360) * (Math.PI / 180)
    const dist = 0.026 + (i % 4) * 0.007
    const destination = {
      lat: clampLat(pickup.lat + Math.cos(angle) * dist),
      lng: clampLng(pickup.lng + (Math.sin(angle) * dist) / 0.866),
    }
    // accepted jobs occupy PRV-1..8, one each; completed keep their provider
    const provider =
      status === 'accepted' ? providers[acceptedIdx++]
      : status === 'completed' ? providers[i % 10]
      : null
    const acceptedAgo = Math.max(2, createdAgo - 5)
    const finishedAgo = Math.max(1, createdAgo - (status === 'completed' ? 42 : 18))
    return {
      customerName: `${NAMES[(i * 3) % 10]} ${NAMES[(i + 4) % 10]}`,
      provider: provider ? { id: provider.id, name: provider.name } : null,
      status, pickup, destination,
      createdAt: iso(createdAgo),
      updatedAt: iso(status === 'pending' ? createdAgo : status === 'accepted' ? acceptedAgo : finishedAgo),
      acceptedAt: status === 'accepted' || status === 'completed' ? iso(acceptedAgo) : null,
      pickedUpAt: status === 'completed' ? iso(Math.max(1, acceptedAgo - 12)) : null,
      completedAt: status === 'completed' ? iso(finishedAgo) : null,
      cancelledAt: status === 'cancelled' ? iso(finishedAgo) : null,
      version: 1,
    }
  })

  // Chronological IDs: REQ-1001 is the oldest, REQ-1036 the newest.
  // Default board/table sort is createdAt desc, so the first screen is the
  // natural mixed recent sequence above.
  const requests: ServiceRequest[] = newestFirst
    .slice()
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
    .map((r, i) => ({ id: `REQ-${1001 + i}`, ...r }))

  // Busy providers start partway along their accepted job (pickup -> destination)
  // at varied progress; the two available providers sit spread out (PRV-10 stale).
  const progress = [0.35, 0.55, 0.25, 0.65, 0.45, 0.75, 0.3, 0.6]
  let busyIdx = 0
  for (const r of requests) {
    if (r.status !== 'accepted' || !r.provider) continue
    const p = providers.find((x) => x.id === r.provider!.id)!
    const t = progress[busyIdx++ % progress.length]
    p.activeRequestId = r.id
    if (p.phase === 'to-pickup') {
      // Approaching the pickup point from a scattered start.
      const start = scatter(60 + busyIdx * 3)
      p.location = {
        lat: start.lat + (r.pickup.lat - start.lat) * t,
        lng: start.lng + (r.pickup.lng - start.lng) * t,
      }
    } else {
      // Already picked up: en route pickup -> destination.
      r.pickedUpAt = r.acceptedAt
      p.location = {
        lat: r.pickup.lat + (r.destination.lat - r.pickup.lat) * t,
        lng: r.pickup.lng + (r.destination.lng - r.pickup.lng) * t,
      }
    }
  }
  for (const r of requests) { const pr = priceRequest(r); r.priceEgp = pr.priceEgp; r.zone = pr.zone; r.outOfZone = pr.outOfZone
    if (r.status==='completed') { r.proofCode = String(1000 + (Number(r.id.slice(4)) * 7919) % 9000)
      const owner = providers.find((x) => x.id === r.provider?.id); if (owner) owner.deliveriesToday = (owner.deliveriesToday ?? 0) + 1 }
    if (r.status==='accepted' && r.provider) { const owner = providers.find((x) => x.id === r.provider!.id)!
      const remaining = owner.phase === 'delivering' ? haversineKm(owner.location, r.destination)
        : haversineKm(owner.location, r.pickup) + haversineKm(r.pickup, r.destination)
      Object.assign(r, etaRange(remaining)); r.dispatchReason = 'Seeded in-flight shipment (best dispatch score)' } }
  providers[8].location = scatter(41)
  providers[9].location = scatter(47)

  return {
    epoch: `world-${new Date(anchorMs).toISOString().slice(0, 13)}`,
    auditSeq: 0, nowMs: anchorMs,
    requests: new Map(requests.map((r) => [r.id, r])),
    providers: new Map(providers.map((p) => [p.id, p])),
    audit: [],
  }
}

const g = globalThis as typeof globalThis & { __store?: Store }
/** Per-request world context: the deterministic store plus the manual-action
 * journal being replayed/recorded for this request. AsyncLocalStorage keeps
 * concurrent requests (different journals) from leaking into each other. */
export type JournalAction = {
  tick: number; type: 'cancel' | 'assign' | 'reassign' | 'create' | 'audit'
  id?: string; actor: string; body?: unknown
  /** World window this action belongs to. Actions from another window
   * (or legacy audit entries) must never replay into the current world:
   * they polluted the audit log with REQ-37xx events beside a REQ-16xx
   * board and bloated the journal cookie past browser limits. */
  anchorMs?: number
  audit?: { action: string; entityId: string; detail: string }
}
export type WorldContext = { store: Store; journal: JournalAction[]; dirty: boolean; replaying: boolean; tick: number; anchorMs: number; snapshotTick?: number }
export const worldContext = new AsyncLocalStorage<WorldContext>()
export const store = () => worldContext.getStore()?.store ?? (g.__store ??= seedAt(Date.now()))
export const resetStore = () => { g.__store = seedAt(Date.now()) }
/** World clock: deterministic tick time inside a replay, wall clock outside. */
export const worldNowMs = () => worldContext.getStore()?.store.nowMs ?? Date.now()
export const worldNowIso = () => new Date(worldNowMs()).toISOString()

export function logAudit(actor: string, action: string, entityId: string, detail: string, meta?: AuditMeta) {
  // Audit holds real operational events only. Login/logout/copilot chatter
  // repeated on every replay and buried assignments/cancellations.
  if (action === 'login' || action === 'logout' || action.startsWith('copilot')) return
  const s = store()
  const at = worldNowIso()
  // Replay must never duplicate an event: identical action/entity/detail
  // at the same world instant is the same event, generated twice.
  if (s.audit.some((e) => e.at === at && e.action === action && e.entityId === entityId && e.detail === detail)) return
  s.audit.unshift({ id: `audit-${++s.auditSeq}`, at, actor, action, entityId, detail, ...(meta ? { meta } : {}) })
  if (s.audit.length > 240) s.audit.length = 200
  // Only manual operations (cancel/assign/reassign/create) enter the
  // journal, via record() in requests.ts, and their audit entries
  // regenerate on replay. Login/logout/copilot audits must NOT enter it:
  // they differ per tab, evict real manual actions from the capped
  // journal, and fork tabs into different worlds.
}
