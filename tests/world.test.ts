import { expect, it } from 'vitest'
import { applyJournalAction } from '@/server/requests'
import { buildWorld, worldClock } from '@/server/simulator'
import type { JournalAction } from '@/server/store'
import { routeProgress } from '@/features/providers/routing'
import { mergeList } from '@/features/live/merge'

const snapshot = (w: ReturnType<typeof buildWorld>) => JSON.stringify({
  epoch: w.epoch,
  requests: [...w.requests.values()],
  providers: [...w.providers.values()],
  audit: w.audit,
})

it('multi-instance determinism: same anchor+tick+journal, identical world', () => {
  const anchor = Date.UTC(2026, 11, 29)
  const a = buildWorld(anchor, 4000, [], applyJournalAction)
  const b = buildWorld(anchor, 4000, [], applyJournalAction)
  expect(snapshot(a)).toBe(snapshot(b))
  expect(a.epoch).toBe('world-2026-12-29T00')
  // No accepted -> pending flip and no provider teleport between ticks:
  const c = buildWorld(anchor, 4001, [], applyJournalAction)
  for (const r of a.requests.values()) {
    const next = c.requests.get(r.id)
    if (r.status === 'accepted' && next) expect(next.status).not.toBe('pending')
  }
  for (const p of a.providers.values()) {
    const next = c.providers.get(p.id)!
    const jump = Math.hypot(next.location.lat - p.location.lat, next.location.lng - p.location.lng)
    expect(jump).toBeLessThan(0.01) // ~1km max per 3s tick, never across the city
  }
})

it('journal actions replay identically on any instance', () => {
  const anchor = Date.UTC(2026, 11, 29)
  const base = buildWorld(anchor, 100, [], applyJournalAction)
  const pending = [...base.requests.values()].find((r) => r.status === 'pending')!
  const journal: JournalAction[] = [{ tick: 100, type: 'cancel', id: pending.id, actor: 'admin@example.com' }]
  const a = buildWorld(anchor, 500, journal, applyJournalAction)
  const b = buildWorld(anchor, 500, journal, applyJournalAction)
  expect(snapshot(a)).toBe(snapshot(b))
  expect(a.requests.get(pending.id)?.status).toBe('cancelled')
})

it('frozen simulator: journal actions stamped with the real tick replay at tick 0', () => {
  // Regression (2026-12-30): with SIMULATOR_AUTOSTART=false the world sits
  // at tick 0 while manual actions carry the real wall-clock tick; replay
  // dropped them as "future" and verifyMutation rejected every frozen-mode
  // cancel/assign/create with 409 MUTATION_NOT_APPLIED.
  const anchor = Date.UTC(2026, 11, 30, 6)
  const prev = process.env.SIMULATOR_AUTOSTART
  process.env.SIMULATOR_AUTOSTART = 'false'
  try {
    const seed = buildWorld(anchor, 3452, [], applyJournalAction)
    const pendings = [...seed.requests.values()].filter((r) => r.status === 'pending')
    expect(pendings.length).toBeGreaterThanOrEqual(2)
    const journal: JournalAction[] = [
      { tick: 3452, type: 'cancel', id: pendings[0].id, actor: 'admin@example.com', anchorMs: anchor },
      { tick: 3453, type: 'assign', id: pendings[1].id, actor: 'admin@example.com', anchorMs: anchor },
      { tick: 3454, type: 'create', id: 'REQ-M3454-9001', actor: 'admin@example.com', anchorMs: anchor,
        body: { customerName: 'Frozen Probe', pickup: { lat: 30.05, lng: 31.25 },
          destination: { lat: 30.06, lng: 31.26 }, forcedId: 'REQ-M3454-9001' } },
    ]
    const w = buildWorld(anchor, 3454, journal, applyJournalAction)
    expect(w.requests.get(pendings[0].id)?.status).toBe('cancelled')
    expect(w.requests.get(pendings[1].id)?.status).toBe('accepted')
    expect(w.requests.get(pendings[1].id)?.provider).not.toBeNull()
    expect(w.requests.get('REQ-M3454-9001')?.status).toBe('pending')
    // Deterministic: rebuilding the same frozen world gives the same result.
    const again = buildWorld(anchor, 3454, journal, applyJournalAction)
    expect(snapshot(again)).toBe(snapshot(w))
  } finally {
    if (prev === undefined) delete process.env.SIMULATOR_AUTOSTART
    else process.env.SIMULATOR_AUTOSTART = prev
  }
})

it('worldClock anchors to a 6h window with 3s ticks', () => {
  const { anchorMs, tick } = worldClock(Date.UTC(2026, 11, 29, 12, 0, 9))
  expect(anchorMs).toBe(Date.UTC(2026, 11, 29, 12))
  expect(tick).toBe(3)
})

it('route progress follows geometry, not the straight line', () => {
  // L-shaped route: east then north. A point near the corner is ~halfway
  // along the geometry even though straight-line progress would differ.
  const points = [
    { lat: 30.0, lng: 31.20 }, { lat: 30.0, lng: 31.30 }, { lat: 30.10, lng: 31.30 },
  ]
  expect(routeProgress(points, { lat: 30.0, lng: 31.25 })).toBeCloseTo(0.27, 1)
  expect(routeProgress(points, { lat: 30.05, lng: 31.30 })).toBeGreaterThan(0.6)
  expect(routeProgress(points, points[2])).toBe(1)
})

it('mergeList treats REST snapshot as authoritative across journal lineages', () => {
  const current = [{ id: 'REQ-1', version: 5, status: 'accepted' }]
  const incoming = [{ id: 'REQ-1', version: 2, status: 'pending' }]
  expect(mergeList(current, incoming)[0].status).toBe('pending') // lower version, newer world: never freeze stale identity
})

it('snapshot pagination is stable: no repeated rows, same total', async () => {
  const { GET: list } = await import('@/app/api/requests/route')
  const { login } = await import('@/server/auth')
  const { NextRequest } = await import('next/server')
  const cookie = `session=${login('admin@example.com', 'Admin123!').id}`
  const get = async (qs: string) => (await list(new NextRequest(`http://localhost/api/requests?${qs}`,
    { headers: { cookie } }), undefined)).json()
  const p1 = await get('page=1&pageSize=10')
  const snap = p1.meta.snapshotTick
  expect(typeof snap).toBe('number')
  const p2 = await get(`page=2&pageSize=10&snapshotTick=${snap}`)
  const p3 = await get(`page=3&pageSize=10&snapshotTick=${snap}`)
  const ids = [...p1.data, ...p2.data, ...p3.data].map((r: { id: string }) => r.id)
  expect(new Set(ids).size).toBe(ids.length)
  expect(p2.meta.total).toBe(p1.meta.total)
  expect(p3.meta.totalPages).toBe(p1.meta.totalPages)
})

it('v23: incremental cache resume equals cold build; identity and totals never flip', () => {
  const anchor = Date.UTC(2026, 11, 29)
  buildWorld(anchor, 1000, [], applyJournalAction)
  const resumed = buildWorld(anchor, 1400, [], applyJournalAction)
  const cold = buildWorld(anchor, 1400, [{ tick: 1, type: 'audit', actor: 'x', audit: { action: 'login', entityId: 'x', detail: 'y' } }], applyJournalAction)
  // Same requests/providers regardless of cache path (audit journal differs only)
  expect(JSON.stringify([...resumed.requests.values()])).toBe(JSON.stringify([...cold.requests.values()]))
  expect(JSON.stringify([...resumed.providers.values()])).toBe(JSON.stringify([...cold.providers.values()]))
  const later = buildWorld(anchor, 1800, [], applyJournalAction)
  for (const r of resumed.requests.values()) {
    const next = later.requests.get(r.id)!
    expect(next.customerName).toBe(r.customerName)
    expect(next.pickup).toEqual(r.pickup)
    if (r.status === 'completed') expect(next.status).toBe('completed')
  }
  expect(later.requests.size).toBeGreaterThanOrEqual(resumed.requests.size)
  const completed = (w: typeof later) => [...w.requests.values()].filter((r) => r.status === 'completed').length
  expect(completed(later)).toBeGreaterThanOrEqual(completed(resumed))
  // Provider deliveries sum == completed count, busy <=> owns accepted
  expect([...later.providers.values()].reduce((n, p) => n + (p.deliveriesToday ?? 0), 0)).toBe(completed(later))
  for (const p of later.providers.values()) {
    const owned = [...later.requests.values()].filter((r) => r.status === 'accepted' && r.provider?.id === p.id)
    expect(p.status === 'busy').toBe(owned.length > 0)
    if (p.phase === 'delivering') expect(later.requests.get(p.activeRequestId!)?.pickedUpAt).not.toBeNull()
  }
  // No pending beside a fresh available courier at tick end
  const anyAvailable = [...later.providers.values()].some((p) => p.status === 'available')
  if (anyAvailable) expect([...later.requests.values()].filter((r) => r.status === 'pending').length).toBe(0)
})

it('v23: manual assign journal replays after its tick and reaches audit', () => {
  const anchor = Date.UTC(2026, 11, 29)
  const base = buildWorld(anchor, 60, [], applyJournalAction)
  const pending = [...base.requests.values()].find((r) => r.status === 'pending')!
  const journal: JournalAction[] = [{ tick: 60, type: 'assign', id: pending.id, actor: 'admin@example.com' }]
  const w = buildWorld(anchor, 120, journal, applyJournalAction)
  const r = w.requests.get(pending.id)!
  expect(['accepted', 'completed']).toContain(r.status)
  expect(r.provider).not.toBeNull()
  expect(w.audit.some((a) => a.action === 'assign' && a.entityId === pending.id)).toBe(true)
  expect(r.etaLow).not.toBeNull()
})
