import { beforeEach, expect, it } from 'vitest'
import { NextRequest } from 'next/server'
import { pendingPriority, priceRequest, rankProviders, slaRisk } from '@/shared/logic'
import { login } from '@/server/auth'
import { resetStore, store } from '@/server/store'
import { POST as reassign } from '@/app/api/requests/[id]/reassign/route'
import { GET as audit } from '@/app/api/audit/route'
import { GET as track } from '@/app/api/track/[id]/route'
import { GET as list } from '@/app/api/requests/route'

const req = (url: string, session?: string, method = 'GET') =>
  new NextRequest(`http://localhost${url}`, { method, headers: { host: 'localhost', origin: 'http://localhost', ...(session && { cookie: `session=${session}` }) } })
beforeEach(resetStore)

it('prices by distance and zone, flags out-of-zone', () => {
  const inside = priceRequest({ pickup: { lat: 30.045, lng: 31.24 }, destination: { lat: 30.06, lng: 31.26 } } as never)
  expect(inside.zone).toBe('Central Cairo'); expect(inside.priceEgp).toBeGreaterThan(45)
  const far = priceRequest({ pickup: { lat: 29.9, lng: 31.0 }, destination: { lat: 29.95, lng: 31.05 } } as never)
  expect(far.outOfZone).toBe(true)
})
it('ranks dispatch by distance, ETA and load only — deliveries today never scores', () => {
  const r = [...store().requests.values()].find((x) => x.status === 'pending')!
  const near = { ...[...store().providers.values()][0], location: r.pickup, activeRequestId: null }
  const farBusy = { ...near, id: 'PRV-X', location: { lat: r.pickup.lat + 0.05, lng: r.pickup.lng }, activeRequestId: 'REQ-1' }
  const ranked = rankProviders([farBusy as never, near as never], r)
  expect(ranked[0].provider.id).toBe(near.id); expect(ranked[0].reason).toContain('available')
  // Same spot/load, wildly different deliveries today: identical score.
  const veteran = { ...near, id: 'PRV-VET', deliveriesToday: 99 }
  const rookie = { ...near, id: 'PRV-NEW', deliveriesToday: 0 }
  const tie = rankProviders([veteran as never, rookie as never], r)
  expect(tie[0].score).toBe(tie[1].score); expect(tie[0].reason).not.toContain('deliveries')
})
it('SLA-risk pending jumps the queue', () => {
  const now = Date.now()
  const old = { id: 'REQ-A', status: 'pending', createdAt: new Date(now - 40 * 60_000).toISOString() } as never
  const fresh = { id: 'REQ-B', status: 'pending', createdAt: new Date(now - 2 * 60_000).toISOString() } as never
  expect(slaRisk(old, now)).toBe(true)
  expect([fresh, old].sort((a, b) => pendingPriority(a, b, now))[0]).toBe(old)
})
it('reassign guards: viewer 403, pending 409, admin transfers accepted', async () => {
  const viewer = login('viewer@example.com', 'Viewer123!').id
  const admin = login('admin@example.com', 'Admin123!').id
  const byStatus = async (status: string) =>
    (await (await list(req(`/api/requests?status=${status}&pageSize=1`, admin), undefined)).json()).data[0]
  const accepted = await byStatus('accepted')
  const pending = (await byStatus('pending')).id
  expect((await reassign(req(`/api/requests/${accepted.id}/reassign`, viewer, 'POST'), { params: Promise.resolve({ id: accepted.id }) })).status).toBe(403)
  expect((await reassign(req(`/api/requests/${pending}/reassign`, admin, 'POST'), { params: Promise.resolve({ id: pending }) })).status).toBe(409)
  const res = await reassign(req(`/api/requests/${accepted.id}/reassign`, admin, 'POST'), { params: Promise.resolve({ id: accepted.id }) })
  expect(res.status).toBe(200)
  const body = await res.json(); expect(body.data.provider.id).not.toBe(accepted.provider!.id)
})
it('audit records actions and public tracking hides customer name', async () => {
  const admin = login('admin@example.com', 'Admin123!').id
  const { logAudit } = await import('@/server/store')
  logAudit('admin@example.com', 'assign', 'REQ-1036', 'test')
  const entries = await (await audit(req('/api/audit', admin), undefined)).json()
  expect(entries.data.some((e: { action: string }) => e.action === 'assign')).toBe(true)
  const t = await (await track(req('/api/track/REQ-1036'), { params: Promise.resolve({ id: 'REQ-1036' }) })).json()
  expect(t.data.id).toBe('REQ-1036'); expect(t.data.customerName).toBeUndefined()
})
