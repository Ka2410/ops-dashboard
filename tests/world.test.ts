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
  expect(a.epoch).toBe('world-2026-12-29')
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

it('worldClock anchors to UTC midnight with 3s ticks', () => {
  const { anchorMs, tick } = worldClock(Date.UTC(2026, 11, 29, 12, 0, 9))
  expect(anchorMs).toBe(Date.UTC(2026, 11, 29))
  expect(tick).toBe(14403)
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

it('mergeList never lets an older version overwrite a newer one', () => {
  const current = [{ id: 'REQ-1', version: 5, status: 'accepted' }]
  const incoming = [{ id: 'REQ-1', version: 2, status: 'pending' }]
  expect(mergeList(current, incoming)[0].status).toBe('accepted')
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
