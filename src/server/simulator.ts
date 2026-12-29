import { SERVICE_ZONES } from '@/server/store'
import 'server-only'
import type { Coords, Provider, ServiceRequest } from '@/shared/types'
import { publish, publishAlert } from './bus'
import { batchCompatible, etaRange, haversineKm, pendingPriority, priceRequest, proofCodeFor, rankProviders, slaRisk } from '@/shared/logic'
import { logAudit } from './store'
import { store } from './store'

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
  nextArrivalTick: number; pauseUntil: Map<string, number>
  freeSince: Map<string, number>; staleUntil: Map<string, number>; lastStaleEnd: Map<string, number>; alerted: Map<string, number>; stoppedSince: Map<string, number>
}
const g = globalThis as typeof globalThis & { __sim?: Sim }
const sim: Sim = (g.__sim ??= {
  rand: Number(process.env.SIMULATOR_SEED) || 42, ticks: 0, nextArrivalTick: 8,
  pauseUntil: new Map(), freeSince: new Map(), staleUntil: new Map(), lastStaleEnd: new Map(), alerted: new Map(), stoppedSince: new Map(),
})
function random() { // mulberry32: same seed, same sequence
  let t = (sim.rand += 0x6d2b79f5)
  t = Math.imul(t ^ (t >>> 15), t | 1)
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296
}
const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v))
const STEP = 0.0012 // ~130 m per tick along the leg; client snaps to OSRM roads
const PENDING_FLOOR = 4 // auto-dispatch only above this, queue stays visible
const PENDING_CAP = 14 // arrivals pause above this

function saveProvider(p: Provider, changes: Partial<Provider>) {
  const next = { ...p, ...changes, version: p.version + 1 }
  store().providers.set(p.id, next)
  publish('provider.updated', next)
  return next
}
function saveRequest(r: ServiceRequest, changes: Partial<ServiceRequest>) {
  const next = { ...r, ...changes, updatedAt: new Date().toISOString(), version: r.version + 1 }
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

function dispatch(provider: Provider, request: ServiceRequest, now: string) {
  const deliveries = [...store().requests.values()].filter((r) => r.status === 'completed' && r.provider?.id === provider.id).length + (provider.deliveriesToday ?? 0)
  const scored = rankProviders([provider], request, () => deliveries)[0]
  // Trip batching: a second nearby pending request rides along, ordered stops.
  const mate = [...store().requests.values()]
    .filter((r) => r.status === 'pending' && r.id !== request.id && batchCompatible(request, r))
    .sort((a, b) => pendingPriority(a, b))[0]
  const batchId = mate ? `BATCH-${request.id.slice(4)}` : null
  saveRequest(request, {
    status: 'accepted', acceptedAt: now,
    provider: { id: provider.id, name: provider.name },
    dispatchReason: `Best score: ${scored.reason}`, batchId, batchStop: mate ? 1 : null,
    ...etaRange(scored.distanceKm + haversineKm(request.pickup, request.destination)),
  })
  if (mate) {
    saveRequest(mate, { status: 'accepted', acceptedAt: now,
      provider: { id: provider.id, name: provider.name }, batchId, batchStop: 2,
      dispatchReason: `Batched with ${request.id}: nearby pickup and destination, stop 2` })
    logAudit('system', 'batch', mate.id, `Batched with ${request.id} on ${provider.name} (stop 2)`)
  }
  saveProvider(provider, {
    status: 'busy', phase: 'to-pickup', activeRequestId: request.id,
    batchRequestIds: mate ? [mate.id] : [], lastLocationAt: now,
  })
  logAudit('system', 'assign', request.id, `Auto-assigned to ${provider.name} — ${scored.reason}`)
  sim.freeSince.delete(provider.id)
}
function alertOnce(key: string, kind: string, text: string) {
  if (sim.ticks - (sim.alerted.get(key) ?? -100) < 20) return
  sim.alerted.set(key, sim.ticks); publishAlert(kind, text)
}

function arriveNewRequest(now: string) {
  const ids = [...store().requests.keys()].map((id) => Number(id.replace(/\D/g, '')))
  const id = `REQ-${Math.max(...ids) + 1}`
  const NAMES = ['Omar', 'Mona', 'Youssef', 'Salma', 'Karim', 'Nour', 'Hana', 'Tarek', 'Laila', 'Adel']
  const pickup = { lat: 30.008 + random() * 0.1, lng: 31.202 + random() * 0.11 }
  const angle = random() * Math.PI * 2
  const d = 0.026 + random() * 0.021
  const destination = {
    lat: clamp(pickup.lat + Math.cos(angle) * d, 29.985, 30.125),
    lng: clamp(pickup.lng + (Math.sin(angle) * d) / 0.866, 31.185, 31.33),
  }
  const request: ServiceRequest = {
    id,
    customerName: `${NAMES[Math.floor(random() * 10)]} ${NAMES[Math.floor(random() * 10)]}`,
    provider: null, status: 'pending', pickup, destination,
    createdAt: now, updatedAt: now,
    acceptedAt: null, pickedUpAt: null, completedAt: null, cancelledAt: null,
    version: 1, ...(() => { const pr = priceRequest({ pickup, destination } as ServiceRequest, SERVICE_ZONES); return { priceEgp: pr.priceEgp, zone: pr.zone, outOfZone: pr.outOfZone } })(),
  }
  store().requests.set(id, request)
  publish('request.updated', request) // created event -> toast / island / bell
}

export function tick() {
  if (sim.epoch !== store().epoch) { // fresh store (tests/restart): reset counters
    sim.epoch = store().epoch; sim.ticks = 0; sim.nextArrivalTick = 8
    sim.pauseUntil.clear(); sim.freeSince.clear(); sim.staleUntil.clear(); sim.lastStaleEnd.clear(); sim.alerted.clear(); sim.stoppedSince.clear()
  }
  const now = new Date().toISOString()
  sim.ticks++
  const requests = () => [...store().requests.values()]
  const pending = () => requests().filter((r) => r.status === 'pending')

  // --- arrivals: replenish the queue at a realistic rate ---
  if (sim.ticks >= sim.nextArrivalTick) {
    if (pending().length < PENDING_CAP) arriveNewRequest(now)
    sim.nextArrivalTick = sim.ticks + 7 + Math.floor(random() * 7) // 21–39s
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
      continue
    }

    // Busy courier goes stale with a shipment: anomaly + Admin can reassign.
    if (p.id === 'PRV-2' && p.activeRequestId && sim.ticks >= 25 && sim.ticks - (sim.lastStaleEnd.get('busy-stale') ?? -200) > 120 && !sim.staleUntil.has('busy-stale')) {
      sim.staleUntil.set('busy-stale', sim.ticks + 12)
      alertOnce('stale-busy', 'anomaly', `${p.name} went stale carrying ${p.activeRequestId} — consider reassigning`)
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
    const urgent = queue.filter((r) => slaRisk(r))
    if (idleTicks >= 2 && (queue.length > PENDING_FLOOR || urgent.length > 0)) {
      const pool = urgent.length ? urgent : queue
      const choice = pool.slice().sort((a, b) => pendingPriority(a, b) || dist(p.location, a.pickup) - dist(p.location, b.pickup))[0]
      dispatch(p, choice, now)
    } else {
      saveProvider(p, { lastLocationAt: now, location: {
        lat: clamp(p.location.lat + (random() - 0.5) * 0.0006, 29.985, 30.125),
        lng: clamp(p.location.lng + (random() - 0.5) * 0.0006, 31.185, 31.33),
      } })
    }
  }

  // --- anomaly detection ---
  for (const r of pending()) if (slaRisk(r)) alertOnce(`sla-${r.id}`, 'anomaly', `${r.id} is at risk of breaching the 30 min SLA`)
  const byZone = new Map<string, number>()
  for (const r of pending()) byZone.set(r.zone ?? 'Central Cairo', (byZone.get(r.zone ?? 'Central Cairo') ?? 0) + 1)
  for (const [zone, n] of byZone) if (n >= 6) alertOnce(`congestion-${zone}`, 'anomaly', `${zone} is congested: ${n} pending requests`)
  for (const p of store().providers.values())
    if (p.activeRequestId && Date.now() - Date.parse(p.lastLocationAt) > 30_000)
      alertOnce(`stopped-${p.id}`, 'anomaly', `${p.name} has stopped too long carrying ${p.activeRequestId}`)
}

export function startSimulator() {
  if (process.env.SIMULATOR_AUTOSTART !== 'false')
    sim.timer ??= setInterval(tick, Number(process.env.SIMULATOR_TICK_MS) || 3000)
}
