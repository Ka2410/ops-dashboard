import 'server-only'
import type { Coords, Provider, ServiceRequest } from '@/shared/types'
import { publish } from './bus'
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
  rand: number; ticks: number; timer?: ReturnType<typeof setInterval>
  nextArrivalTick: number; pauseUntil: Map<string, number>
  freeSince: Map<string, number>; staleUntil: Map<string, number>; lastStaleEnd: Map<string, number>
}
const g = globalThis as typeof globalThis & { __sim?: Sim }
const sim: Sim = (g.__sim ??= {
  rand: Number(process.env.SIMULATOR_SEED) || 42, ticks: 0, nextArrivalTick: 8,
  pauseUntil: new Map(), freeSince: new Map(), staleUntil: new Map(), lastStaleEnd: new Map(),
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
  saveRequest(request, {
    status: 'accepted', acceptedAt: now,
    provider: { id: provider.id, name: provider.name },
  })
  saveProvider(provider, {
    status: 'busy', phase: 'to-pickup', activeRequestId: request.id, lastLocationAt: now,
  })
  sim.freeSince.delete(provider.id)
}

function arriveNewRequest(now: string) {
  const ids = [...store().requests.keys()].map((id) => Number(id.replace(/\D/g, '')))
  const id = `REQ-${Math.max(...ids) + 1}`
  const NAMES = ['Omar', 'Mona', 'Youssef', 'Salma', 'Karim', 'Nour', 'Hana', 'Tarek', 'Laila', 'Adel']
  const pickup = { lat: 30.008 + random() * 0.1, lng: 31.202 + random() * 0.11 }
  const angle = random() * Math.PI * 2
  const d = 0.026 + random() * 0.021
  const request: ServiceRequest = {
    id,
    customerName: `${NAMES[Math.floor(random() * 10)]} ${NAMES[Math.floor(random() * 10)]}`,
    provider: null, status: 'pending', pickup,
    destination: {
      lat: clamp(pickup.lat + Math.cos(angle) * d, 29.985, 30.125),
      lng: clamp(pickup.lng + (Math.sin(angle) * d) / 0.866, 31.185, 31.33),
    },
    createdAt: now, updatedAt: now,
    acceptedAt: null, pickedUpAt: null, completedAt: null, cancelledAt: null,
    version: 1,
  }
  store().requests.set(id, request)
  publish('request.updated', request) // created event -> toast / island / bell
}

export function tick() {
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
    // --- stale/offline cycle: only while available, then recovers ---
    const staleUntil = sim.staleUntil.get(p.id)
    if (staleUntil !== undefined) {
      if (sim.ticks < staleUntil) continue // silent: location goes stale
      sim.staleUntil.delete(p.id)
      sim.lastStaleEnd.set(p.id, sim.ticks)
      saveProvider(p, { status: 'available', phase: 'available', activeRequestId: null, lastLocationAt: now })
      sim.freeSince.set(p.id, sim.ticks)
      continue
    }
    if (p.id === 'PRV-10' && p.phase === 'available' && sim.ticks >= 20 && sim.ticks - (sim.lastStaleEnd.get(p.id) ?? -100) > 40) {
      sim.staleUntil.set(p.id, sim.ticks + 15) // ~45s silent, then recovers
      saveProvider(p, { status: 'offline', phase: 'offline', activeRequestId: null })
      continue
    }

    const job = p.activeRequestId ? store().requests.get(p.activeRequestId) : undefined
    if (p.phase === 'to-pickup' || p.phase === 'delivering') {
      if (!job || job.status !== 'accepted') { // safety: never busy without a shipment
        saveProvider(p, { status: 'available', phase: 'available', activeRequestId: null, lastLocationAt: now })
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
        saveRequest(job, { status: 'completed', completedAt: now }) // delivered event
        saveProvider(p, {
          status: 'available', phase: 'available', activeRequestId: null,
          location: { ...job.destination }, lastLocationAt: now,
        })
        sim.pauseUntil.set(p.id, sim.ticks + 1)
        sim.freeSince.set(p.id, sim.ticks)
      }
      continue
    }

    // --- available: idle drift, then auto-dispatch after a short delay ---
    if (!sim.freeSince.has(p.id)) sim.freeSince.set(p.id, sim.ticks)
    const queue = pending()
    const idleTicks = sim.ticks - (sim.freeSince.get(p.id) ?? sim.ticks)
    if (queue.length > PENDING_FLOOR && idleTicks >= 2) {
      const nearest = queue.slice().sort((a, b) => dist(p.location, a.pickup) - dist(p.location, b.pickup))[0]
      dispatch(p, nearest, now)
    } else {
      saveProvider(p, { lastLocationAt: now, location: {
        lat: clamp(p.location.lat + (random() - 0.5) * 0.0006, 29.985, 30.125),
        lng: clamp(p.location.lng + (random() - 0.5) * 0.0006, 31.185, 31.33),
      } })
    }
  }
}

export function startSimulator() {
  if (process.env.SIMULATOR_AUTOSTART !== 'false')
    sim.timer ??= setInterval(tick, Number(process.env.SIMULATOR_TICK_MS) || 3000)
}
