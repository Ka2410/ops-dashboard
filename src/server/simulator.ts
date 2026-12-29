import 'server-only'
import type { Provider, ServiceRequest } from '@/shared/types'
import { publish } from './bus'
import { store } from './store'

type Sim = { rand: number; ticks: number; timer?: ReturnType<typeof setInterval> }
const g = globalThis as typeof globalThis & { __sim?: Sim }
const sim = (g.__sim ??= { rand: Number(process.env.SIMULATOR_SEED) || 42, ticks: 0 })
// mulberry32: same seed, same sequence
function random() {
  let t = (sim.rand += 0x6d2b79f5)
  t = Math.imul(t ^ (t >>> 15), t | 1)
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296
}
const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v))

function saveProvider(p: Provider, changes: Partial<Provider>) {
  const next = { ...p, ...changes, version: p.version + 1 }
  store().providers.set(p.id, next)
  publish('provider.updated', next)
}
function saveRequest(r: ServiceRequest, changes: Partial<ServiceRequest>) {
  const next = { ...r, ...changes, updatedAt: new Date().toISOString(), version: r.version + 1 }
  store().requests.set(r.id, next)
  publish('request.updated', next)
}

export function tick() {
  const now = new Date().toISOString()
  sim.ticks++
  const all = [...store().requests.values()]
  const acceptedByProvider = new Map(
    all.filter((r) => r.status === 'accepted' && r.provider).map((r) => [r.provider!.id, r]),
  )

  for (const p of store().providers.values()) {
    if (p.id === 'PRV-10') continue // stays silent to demonstrate a stale location
    const job = acceptedByProvider.get(p.id)
    if (p.status === 'busy' && job) {
      // Drive toward the job destination (~200 m per tick). The client snaps
      // this progress onto the OSRM road geometry, so the marker follows roads.
      const dLat = job.destination.lat - p.location.lat
      const dLng = job.destination.lng - p.location.lng
      const dist = Math.hypot(dLat, dLng * 0.866)
      const step = 0.0018
      if (dist <= step) {
        saveRequest(job, { status: 'completed', completedAt: now })
        saveProvider(p, { status: 'available', lastLocationAt: now, location: { ...job.destination } })
      } else {
        const t = step / dist
        saveProvider(p, {
          lastLocationAt: now,
          location: { lat: p.location.lat + dLat * t, lng: p.location.lng + dLng * t },
        })
      }
    } else {
      // Available providers drift slightly around their area.
      saveProvider(p, { lastLocationAt: now, location: {
        lat: clamp(p.location.lat + (random() - 0.5) * 0.0008, 29.985, 30.125),
        lng: clamp(p.location.lng + (random() - 0.5) * 0.0008, 31.185, 31.33),
      } })
    }
  }

  if (sim.ticks % 3) return
  const requests = [...store().requests.values()]
  const providers = [...store().providers.values()]
  const pending = requests.filter((r) => r.status === 'pending')
  const free = providers.find((p) => p.status === 'available' && p.id !== 'PRV-10')
  // Assign the oldest pending job to a free provider, always keeping a
  // pending queue visible for the board/cancel demo.
  if (free && pending.length > 5) {
    saveRequest(pending[0], { status: 'accepted', acceptedAt: now, provider: { id: free.id, name: free.name } })
    saveProvider(free, { status: 'busy' })
  }
}

export function startSimulator() {
  if (process.env.SIMULATOR_AUTOSTART !== 'false')
    sim.timer ??= setInterval(tick, Number(process.env.SIMULATOR_TICK_MS) || 3000)
}
