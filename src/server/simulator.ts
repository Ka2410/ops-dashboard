import { SERVICE_ZONES } from '@/server/store'
import 'server-only'
import type { Coords, Provider, ServiceRequest } from '@/shared/types'
import { publish, publishAlert, setPublishSuppressed } from './bus'
import { etaRange, haversineKm, pendingPriority, priceRequest, proofCodeFor, rankProviders, slaRisk } from '@/shared/logic'
import { logAudit, seedAt, store, worldContext, type JournalAction, type Store } from './store'

/**
 * Coherent logistics state machine (one tick = 3s of accelerated demo time):
 *
 *   Provider: available ──dispatch──▶ to-pickup ──arrive+pause──▶ delivering
 *             ▲                                                    │
 *             └──────────────── delivered + pause ◀────────────────┘
 *   Request:  pending ──assigned──▶ accepted ──picked up──▶ accepted
 *             ──delivered──▶ completed        (cancelled: admin, pending only)
 *
 * Invariants: a busy provider has exactly one active shipment; an available
 * provider has none. New requests arrive every ~21–39s while the pending
 * queue is below its cap, and free providers auto-dispatch to the nearest
 * pending request after a short delay while the queue is above its floor —
 * so pending stays in a believable band and work never stalls or drains.
 * Manual Admin "Assign Nearest" uses the same transition and 409 guards, so
 * manual and auto dispatch cannot double-assign.
 */
type Sim = {
  epoch?: string; rand: number; ticks: number; timer?: ReturnType<typeof setInterval>
  nextArrivalTick: number; arrivalSeq: number; pauseUntil: Map<string, number>
  freeSince: Map<string, number>; staleUntil: Map<string, number>; lastStaleEnd: Map<string, number>; alerted: Map<string, number>; stoppedSince: Map<string, number>
}
const freshSim = (): Sim => ({
  rand: Number(process.env.SIMULATOR_SEED) || 42, ticks: 0, nextArrivalTick: 8, arrivalSeq: 0,
  pauseUntil: new Map(), freeSince: new Map(), staleUntil: new Map(), lastStaleEnd: new Map(), alerted: new Map(), stoppedSince: new Map(),
})
const g = globalThis as typeof globalThis & { __sim?: Sim }
let sim: Sim = (g.__sim ??= freshSim())
function random() { // mulberry32: same seed, same sequence
  let t = (sim.rand += 0x6d2b79f5)
  t = Math.imul(t ^ (t >>> 15), t | 1)
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296
}
const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v))
const STEP = 0.0008 // ~89 m per 3s tick = SIM_SPEED_KMH; ETA derives from same speed
const PENDING_CAP = 14 // arrivals pause above this

function saveProvider(p: Provider, changes: Partial<Provider>) {
  const next = { ...p, ...changes, version: p.version + 1 }
  store().providers.set(p.id, next)
  publish('provider.updated', next)
  return next
}
function saveRequest(r: ServiceRequest, changes: Partial<ServiceRequest>) {
  const next = { ...r, ...changes, updatedAt: new Date(store().nowMs).toISOString(), version: r.version + 1 }
  store().requests.set(r.id, next)
  publish('request.updated', next)
  return next
}
const dist = (a: Coords, b: Coords) => Math.hypot(b.lat - a.lat, (b.lng - a.lng) * 0.866)
function moveToward(from: Coords, to: Coords): Coords | null {
  const d = dist(from, to)
  if (d <= STEP) return null // arrived
  const t = STEP / d
  return { lat: from.lat + (to.lat - from.lat) * t, lng: from.lng + (to.lng - from.lng) * t }
}

let onDispatch: ((...ids: string[]) => void) | null = null
function dispatch(provider: Provider, request: ServiceRequest, now: string) {
  onDispatch?.(request.id)
  const scored = rankProviders([provider], request)[0]
  // No auto-batching: batching hid the pending queue inside 'accepted'
  // (busy/accepted counts diverged, stop 2 waited invisibly). Batching
  // remains a manual Admin choice when no courier is free.
  const mate = undefined as ServiceRequest | undefined
  const batchId = mate ? `BATCH-${request.id.slice(4)}` : null
  saveRequest(request, {
    status: 'accepted', acceptedAt: now,
    provider: { id: provider.id, name: provider.name },
    dispatchReason: `Auto-dispatch score: ${scored.reason}`, batchId, batchStop: mate ? 1 : null,
    ...etaRange(scored.distanceKm + haversineKm(request.pickup, request.destination)),
  })
  if (mate) {
    saveRequest(mate, { status: 'accepted', acceptedAt: now,
      provider: { id: provider.id, name: provider.name }, batchId, batchStop: 2,
      dispatchReason: `Batched with ${request.id}: nearby pickup and destination, stop 2` })
    logAudit('system', 'batch', mate.id, `Batched with ${request.id} on ${provider.name} (stop 2)`, { providerId: provider.id, providerName: provider.name, customerName: mate.customerName, before: 'pending · unassigned', after: `accepted · ${provider.name} (stop 2)`, reason: `Nearby pickup and destination, batched with ${request.id}` })
  }
  saveProvider(provider, {
    status: 'busy', phase: 'to-pickup', activeRequestId: request.id,
    batchRequestIds: mate ? [mate.id] : [], lastLocationAt: now,
  })
  logAudit('system', 'assign', request.id, `Auto-assigned to ${provider.name} — ${scored.reason}`, { providerId: provider.id, providerName: provider.name, customerName: request.customerName, before: 'pending · unassigned', after: `accepted · ${provider.name}`, score: Math.round(scored.score * 10) / 10, reason: scored.reason })
  sim.freeSince.delete(provider.id)
}
function alertOnce(key: string, kind: string, text: string) {
  if (sim.ticks - (sim.alerted.get(key) ?? -100) < 20) return
  sim.alerted.set(key, sim.ticks); publishAlert(kind, text)
}

// Arrival identity is a pure function of its sequence index: name/coords
// can never change across tabs, journals, cache hits or reloads, and an ID
// is never reused for a different customer.
const hash01 = (n: number) => { let t = (n * 2654435761) >>> 0; t ^= t >>> 15; t = Math.imul(t, 2246822519); t ^= t >>> 13; return (t >>> 0) / 4294967296 }
function arriveNewRequest(now: string) {
  const seq = sim.arrivalSeq++
  const id = `REQ-${1037 + seq}`
  if (store().requests.has(id)) return
  const NAMES = ['Omar', 'Mona', 'Youssef', 'Salma', 'Karim', 'Nour', 'Hana', 'Tarek', 'Laila', 'Adel']
  const h = (k: number) => hash01(1000 + seq * 17 + k)
  const pickup = { lat: 30.008 + h(1) * 0.1, lng: 31.202 + h(2) * 0.11 }
  const angle = h(3) * Math.PI * 2
  const d = 0.026 + h(4) * 0.021
  const destination = {
    lat: clamp(pickup.lat + Math.cos(angle) * d, 29.985, 30.125),
    lng: clamp(pickup.lng + (Math.sin(angle) * d) / 0.866, 31.185, 31.33),
  }
  const request: ServiceRequest = {
    id,
    customerName: `${NAMES[Math.floor(h(5) * 10)]} ${NAMES[Math.floor(h(6) * 10)]}`,
    provider: null, status: 'pending', pickup, destination,
    createdAt: now, updatedAt: now,
    acceptedAt: null, pickedUpAt: null, completedAt: null, cancelledAt: null,
    version: 1, ...(() => { const pr = priceRequest({ pickup, destination } as ServiceRequest, SERVICE_ZONES); return { priceEgp: pr.priceEgp, zone: pr.zone, outOfZone: pr.outOfZone } })(),
  }
  store().requests.set(id, request)
  publish('request.updated', request) // created event -> toast / island / bell
}

function tickInner() {
  if (sim.epoch !== store().epoch) { // fresh store (tests/restart): reset counters
    sim.epoch = store().epoch; sim.ticks = 0; sim.nextArrivalTick = 8; sim.arrivalSeq = 0
    sim.pauseUntil.clear(); sim.freeSince.clear(); sim.staleUntil.clear(); sim.lastStaleEnd.clear(); sim.alerted.clear(); sim.stoppedSince.clear()
  }
  sim.ticks++
  store().nowMs += TICK_MS
  const now = new Date(store().nowMs).toISOString()
  const requests = () => [...store().requests.values()]
  // One pass per tick (world grows all day; per-provider full scans made
  // cold replay at 28k ticks time out).
  let pendingCache: ServiceRequest[] | null = null
  const pending = () => (pendingCache ??= requests().filter((r) => r.status === 'pending'))
  const dropPending = (...ids: string[]) => { if (pendingCache) pendingCache = pendingCache.filter((r) => !ids.includes(r.id)) }
  onDispatch = dropPending
  // Invariant repair, derived from one snapshot: busy <=> owns an accepted
  // shipment (active or batch stop); available <=> owns none. A provider
  // can never read Available/No shipment while delivering.
  const ownedBy = new Map<string, ServiceRequest[]>()
  for (const r of store().requests.values())
    if (r.status === 'accepted' && r.provider) ownedBy.set(r.provider.id, [...(ownedBy.get(r.provider.id) ?? []), r])
  for (const p of [...store().providers.values()]) {
    const owned = ownedBy.get(p.id) ?? []
    if (owned.length && p.status !== 'busy') {
      const active = owned.find((r) => r.id === p.activeRequestId) ?? owned[0]
      saveProvider(p, { status: 'busy', phase: active.pickedUpAt ? 'delivering' : 'to-pickup',
        activeRequestId: active.id, batchRequestIds: owned.filter((r) => r.id !== active.id).map((r) => r.id) })
    } else if (!owned.length && p.status === 'busy') {
      saveProvider(p, { status: 'available', phase: 'available', activeRequestId: null, batchRequestIds: [], lastLocationAt: now })
      sim.freeSince.set(p.id, sim.ticks)
    }
  }

  // --- arrivals: replenish the queue at a realistic rate ---
  if (sim.ticks >= sim.nextArrivalTick) {
    if (pending().length < PENDING_CAP) { arriveNewRequest(now); pendingCache = null }
    sim.nextArrivalTick = sim.ticks + 4 + Math.floor(random() * 5) // 12–24s: demand slightly above fleet capacity, queue believable
  }

  // Stale assigned courier (>45s silent with a shipment): auto-transfer to
  // a fresh available courier; old courier rests offline. Never leave a
  // shipment assigned to a stale courier while a replacement is free.
  for (const p of [...store().providers.values()]) {
    if (p.status !== 'busy' || !p.activeRequestId) continue
    if (store().nowMs - Date.parse(p.lastLocationAt) <= 45_000) continue
    const job = store().requests.get(p.activeRequestId)
    const replacement = [...store().providers.values()]
      .filter((x) => x.status === 'available' && store().nowMs - Date.parse(x.lastLocationAt) <= 20_000)
      .sort((a, b) => dist(a.location, job?.pickup ?? p.location) - dist(b.location, job?.pickup ?? p.location))[0]
    if (!job || !replacement) continue
    const group = requests().filter((r) => r.status === 'accepted' && r.provider?.id === p.id)
    for (const item of group) saveRequest(item, { provider: { id: replacement.id, name: replacement.name },
      dispatchReason: `Auto-reassigned from stale courier ${p.name} to ${replacement.name}` })
    saveProvider(replacement, { status: 'busy', phase: job.pickedUpAt ? 'delivering' : 'to-pickup',
      activeRequestId: job.id, batchRequestIds: group.filter((r) => r.id !== job.id).map((r) => r.id),
      location: job.pickedUpAt ? { ...p.location } : replacement.location, lastLocationAt: now })
    saveProvider(p, { status: 'offline', phase: 'offline', activeRequestId: null, batchRequestIds: [] })
    logAudit('system', 'reassign', job.id, `Auto-reassigned ${job.id} from stale ${p.name} to ${replacement.name}`, { providerId: replacement.id, providerName: replacement.name, fromProviderId: p.id, fromProviderName: p.name, customerName: job.customerName, before: `accepted · ${p.name} (stale)`, after: `accepted · ${replacement.name}`, reason: `${p.name} silent for over 45s with a shipment; nearest fresh courier took over` })
    alertOnce(`stale-reassign-${job.id}`, 'anomaly', `${job.id} auto-reassigned from stale ${p.name} to ${replacement.name}`)
  }
  for (const p of [...store().providers.values()]) {
    // --- stale/offline cycle: silent for a while, then recovers ---
    // Covers the periodic stale provider and a courier freed by an Admin
    // reassign (set offline in the API): offline never dispatches/drifts.
    if (p.phase === 'offline' && !sim.staleUntil.has(p.id))
      sim.staleUntil.set(p.id, sim.ticks + 15) // ~45s recovery
    const staleUntil = sim.staleUntil.get(p.id)
    if (staleUntil !== undefined && p.phase !== 'offline') sim.staleUntil.delete(p.id) // stale entry, provider moved on
    else if (staleUntil !== undefined) {
      if (sim.ticks < staleUntil) continue // silent: location goes stale
      sim.staleUntil.delete(p.id)
      sim.lastStaleEnd.set(p.id, sim.ticks)
      saveProvider(p, { status: 'available', phase: 'available', activeRequestId: null, batchRequestIds: [], lastLocationAt: now })
      sim.freeSince.set(p.id, sim.ticks)
      continue
    }
    if (p.id === 'PRV-10' && p.phase === 'available' && sim.ticks >= 3 && sim.ticks - (sim.lastStaleEnd.get(p.id) ?? -100) > 40) {
      sim.staleUntil.set(p.id, sim.ticks + 15) // ~45s silent, then recovers
      saveProvider(p, { status: 'offline', phase: 'offline', activeRequestId: null })
      logAudit('system', 'stale', p.id, `${p.name} went stale / offline — location stopped updating`, { providerId: p.id, providerName: p.name, before: 'available', after: 'stale / offline', reason: 'No location update; excluded from dispatch until it recovers' })
      continue
    }

    // Busy courier goes stale with a shipment: anomaly + Admin can reassign.
    if (p.id === 'PRV-2' && p.activeRequestId && sim.ticks >= 25 && sim.ticks - (sim.lastStaleEnd.get('busy-stale') ?? -200) > 120 && !sim.staleUntil.has('busy-stale')) {
      sim.staleUntil.set('busy-stale', sim.ticks + 12)
      alertOnce('stale-busy', 'anomaly', `${p.name} went stale carrying ${p.activeRequestId} — consider reassigning`)
      logAudit('system', 'stale', p.activeRequestId, `${p.name} went stale carrying ${p.activeRequestId} — consider reassigning`, { providerId: p.id, providerName: p.name, requestId: p.activeRequestId, before: `accepted · ${p.name}`, after: `accepted · ${p.name} (stale)`, reason: 'Courier location froze with a shipment on board' })
    }
    if (sim.staleUntil.has('busy-stale') && p.id === 'PRV-2') {
      if (!p.activeRequestId) { // shipment was reassigned away mid-freeze
        sim.staleUntil.delete('busy-stale'); sim.lastStaleEnd.set('busy-stale', sim.ticks)
      } else if (sim.ticks < (sim.staleUntil.get('busy-stale') ?? 0)) {
        continue // frozen, location stale
      } else {
        sim.staleUntil.delete('busy-stale'); sim.lastStaleEnd.set('busy-stale', sim.ticks)
        saveProvider(p, { lastLocationAt: now })
      }
    }
    const job = p.activeRequestId ? store().requests.get(p.activeRequestId) : undefined
    if (p.phase === 'to-pickup' || p.phase === 'delivering') {
      if (!job || job.status !== 'accepted') { // safety: never busy without a shipment
        saveProvider(p, { status: 'available', phase: 'available', activeRequestId: null, batchRequestIds: [], lastLocationAt: now })
        sim.freeSince.set(p.id, sim.ticks)
        continue
      }
      if ((sim.pauseUntil.get(p.id) ?? 0) > sim.ticks) { // pickup/dropoff pause
        saveProvider(p, { lastLocationAt: now })
        continue
      }
      const target = p.phase === 'to-pickup' ? job.pickup : job.destination
      const next = moveToward(p.location, target)
      if (next) {
        saveProvider(p, { location: next, lastLocationAt: now })
      } else if (p.phase === 'to-pickup') {
        saveRequest(job, { pickedUpAt: now }) // picked-up event
        saveProvider(p, { phase: 'delivering', location: { ...job.pickup }, lastLocationAt: now })
        sim.pauseUntil.set(p.id, sim.ticks + 1)
      } else {
        saveRequest(job, { status: 'completed', completedAt: now, proofCode: proofCodeFor(job.id) }) // delivered + proof code
        const nextBatchId = (p.batchRequestIds ?? []).find((id) => store().requests.get(id)?.status === 'accepted')
        if (nextBatchId) {
          saveProvider(p, { status: 'busy', phase: 'to-pickup', activeRequestId: nextBatchId,
            batchRequestIds: (p.batchRequestIds ?? []).filter((id) => id !== nextBatchId),
            deliveriesToday: (p.deliveriesToday ?? 0) + 1,
            location: { ...job.destination }, lastLocationAt: now })
        } else {
          saveProvider(p, {
            status: 'available', phase: 'available', activeRequestId: null, batchRequestIds: [],
            deliveriesToday: (p.deliveriesToday ?? 0) + 1,
            location: { ...job.destination }, lastLocationAt: now,
          })
          sim.freeSince.set(p.id, sim.ticks)
        }
        sim.pauseUntil.set(p.id, sim.ticks + 1)
      }
      continue
    }

    if (p.phase !== 'available' || p.status !== 'available') continue // offline/busy handled above
    // --- available: idle drift, then auto-dispatch after a short delay ---
    if (!sim.freeSince.has(p.id)) sim.freeSince.set(p.id, sim.ticks)
    const queue = pending()
    const idleTicks = sim.ticks - (sim.freeSince.get(p.id) ?? sim.ticks)
    const urgent = queue.filter((r) => slaRisk(r, store().nowMs))
    if (idleTicks >= 1 && queue.length > 0) { // idle courier + pending work: dispatch now, never wait beside a queue
      const pool = urgent.length ? urgent : queue
      const choice = pool.slice().sort((a, b) => pendingPriority(a, b, store().nowMs) || dist(p.location, a.pickup) - dist(p.location, b.pickup))[0]
      dispatch(p, choice, now)
    } else {
      saveProvider(p, { lastLocationAt: now, location: {
        lat: clamp(p.location.lat + (hash01(sim.ticks * 31 + p.id.charCodeAt(4)) - 0.5) * 0.0006, 29.985, 30.125),
        lng: clamp(p.location.lng + (hash01(sim.ticks * 37 + p.id.charCodeAt(4)) - 0.5) * 0.0006, 31.185, 31.33),
      } })
    }
  }

  // --- anomaly detection ---
  for (const r of pending()) if (slaRisk(r, store().nowMs)) alertOnce(`sla-${r.id}`, 'anomaly', `${r.id} is at risk of breaching the 30 min SLA`)
  const byZone = new Map<string, number>()
  for (const r of pending()) byZone.set(r.zone ?? 'Central Cairo', (byZone.get(r.zone ?? 'Central Cairo') ?? 0) + 1)
  for (const [zone, n] of byZone) if (n >= 6) alertOnce(`congestion-${zone}`, 'anomaly', `${zone} is congested: ${n} pending requests`)
  for (const p of store().providers.values())
    if (p.activeRequestId && store().nowMs - Date.parse(p.lastLocationAt) > 30_000)
      alertOnce(`stopped-${p.id}`, 'anomaly', `${p.name} has stopped too long carrying ${p.activeRequestId}`)
}

export const TICK_MS = 3000
/** One tick of the process-global world (tests / local single instance). */
export function tick() { tickInner() }
/** Interval simulator is retired: state is a pure function of (anchor, tick,
 * journal), so every serverless instance computes the same world on demand
 * and SSE diffs successive snapshots. Kept as a no-op for callers. */
export function startSimulator() {}

/** Anchor = UTC midnight; tick = elapsed 3s steps. Same (anchor, tick,
 * journal) => byte-identical world on any instance, so providers never
 * jump and accepted never flips back to pending across instances. */
export const WORLD_WINDOW_MS = 6 * 60 * 60_000
export function worldClock(nowMs = Date.now()) {
  // 6-hour deterministic window: bounds cold replay and world size without
  // pruning history mid-window (pruning flipped totals/identities).
  const anchorMs = Math.floor(nowMs / WORLD_WINDOW_MS) * WORLD_WINDOW_MS
  return { anchorMs, tick: Math.floor((nowMs - anchorMs) / TICK_MS) }
}

// Terminal requests are NEVER pruned: deleting history made totals and
// completed counts decrease between pages and let IDs be reused with a
// different customer. Checkpoint caching bounds replay cost instead.

type Checkpoint = { anchorMs: number; tick: number; world: Store; sim: Sim }
const cache = new Map<string, Checkpoint>()
/** Build the world for a tick, replaying manual journal actions at their
 * original ticks so cancel/assign/reassign/create stay coherent forever. */
export function buildWorld(anchorMs: number, targetTick: number, journal: JournalAction[],
  applyAction: (a: JournalAction) => void): Store {
  const frozen = process.env.SIMULATOR_AUTOSTART === 'false'
  const ticks = frozen ? 0 : targetTick
  const cacheKey = `${anchorMs}:${frozen ? 'frozen' : 'live'}:${JSON.stringify(journal)}`
  const hit = cache.get(cacheKey)
  const resume = hit && hit.anchorMs === anchorMs && hit.tick <= ticks ? hit : undefined
  if (resume && resume.tick === ticks) return structuredClone(resume.world)
  const world = resume ? structuredClone(resume.world) : seedAt(anchorMs)
  const startTick = resume ? resume.tick : 0
  const byTick = new Map<number, JournalAction[]>()
  const seen = new Set<string>()
  for (const a of journal) {
    // Only this window's real manual actions, at or before the target
    // tick, once each. Future/foreign/audit entries generated duplicate
    // audit events for requests that do not exist in this world.
    // Frozen mode: the world sits at tick 0 (the seed the operator saw and
    // acted on) while manual actions carry the real wall-clock tick, so
    // replay them at tick 0 in journal order instead of dropping them as
    // "future" — dropping made verifyMutation reject every frozen-mode
    // cancel/assign/create with MUTATION_NOT_APPLIED.
    if (a.type === 'audit' || (!frozen && a.tick > ticks)) continue
    if (a.anchorMs !== undefined && a.anchorMs !== anchorMs) continue
    const key = `${a.tick}:${a.type}:${a.id ?? ''}:${JSON.stringify(a.body ?? '')}`
    if (seen.has(key)) continue
    seen.add(key)
    const atTick = frozen ? 0 : a.tick
    byTick.set(atTick, [...(byTick.get(atTick) ?? []), a])
  }
  const prevSim = sim
  sim = resume ? structuredClone(resume.sim) : freshSim()
  let replaySim: Sim | undefined
  setPublishSuppressed(true)
  try {
    worldContext.run({ store: world, journal, dirty: false, replaying: true, tick: 0, anchorMs }, () => {
      if (!resume) for (const a of byTick.get(0) ?? []) applyAction(a)
      for (let t = startTick + 1; t <= ticks; t++) {
        tickInner()
        // Manual actions were recorded against the world AFTER tick t had
        // simulated (that is the world the operator saw and acted on), so
        // replay applies them after tick t too. Applying before tick t
        // made visible requests 'not found' and silently dropped assigns.
        for (const a of byTick.get(t) ?? []) applyAction(a)
      }
    })
    replaySim = structuredClone(sim)
  } finally { setPublishSuppressed(false); sim = prevSim }
  if (cache.size > 8) cache.clear()
  // Cache the REPLAY sim (ticks/rand/stale state), not prevSim: caching the
  // wrong sim reset arrivals/stale cycles on every cache resume and forked
  // worlds between instances depending on cache hit/miss.
  cache.set(cacheKey, { anchorMs, tick: ticks, world: structuredClone(world), sim: replaySim ?? freshSim() })
  return world
}
