import { beforeEach, expect, it } from 'vitest'
import { NextRequest } from 'next/server'
import { login } from '@/server/auth'
import { resetStore, store } from '@/server/store'
import { summary, reassignRequest } from '@/server/requests'
import { tick } from '@/server/simulator'
import { GET as audit } from '@/app/api/audit/route'
import { GET as track } from '@/app/api/track/[id]/route'

const req = (url: string, session?: string, method = 'GET') =>
  new NextRequest(`http://localhost${url}`, {
    method,
    headers: { host: 'localhost', origin: 'http://localhost', ...(session && { cookie: `session=${session}` }) },
  })
beforeEach(resetStore)

it('login tolerates email case and surrounding spaces', () => {
  expect(login('  Admin@Example.COM ', 'Admin123!').user.role).toBe('admin')
})

it('audit log is admin-only', async () => {
  const viewer = login('viewer@example.com', 'Viewer123!').id
  const admin = login('admin@example.com', 'Admin123!').id
  expect((await audit(req('/api/audit', viewer), undefined)).status).toBe(403)
  expect((await audit(req('/api/audit', admin), undefined)).status).toBe(200)
  expect((await audit(req('/api/audit'), undefined)).status).toBe(401)
})

it('summary KPIs derive from all requests, not a filtered page', () => {
  const s = summary()
  expect(s.pending).toBe(12)
  expect(s.deliveriesToday).toBeGreaterThan(0)
  expect(s.avgWaitingMinutes).toBeGreaterThan(0)
  expect(s.slaCompliancePct).toBeGreaterThanOrEqual(0)
  expect(s.slaCompliancePct).toBeLessThanOrEqual(100)
})

it('public tracking exposes no coordinates or customer data', async () => {
  const body = await (await track(req('/api/track/REQ-1036'), { params: Promise.resolve({ id: 'REQ-1036' }) })).json()
  expect(body.data.pickup).toBeUndefined()
  expect(body.data.destination).toBeUndefined()
  expect(body.data.customerName).toBeUndefined()
  expect(body.data.provider?.location).toBeUndefined()
  expect('cancelledAt' in body.data).toBe(true)
})

it('reassign moves a batched trip as one group, never orphaning stop 2', () => {
  // Build a batched trip by hand on PRV-1, then transfer it.
  const accepted = [...store().requests.values()].filter((r) => r.status === 'accepted')
  const [a, b] = accepted
  const old = store().providers.get(a.provider!.id)!
  const mate = { ...b, provider: { id: old.id, name: old.name }, batchId: 'BATCH-T', batchStop: 2 }
  store().requests.set(b.id, mate)
  store().requests.set(a.id, { ...a, batchId: 'BATCH-T', batchStop: 1 })
  store().providers.set(old.id, { ...old, activeRequestId: a.id, batchRequestIds: [b.id] })
  // Free a fresh replacement.
  const repl = [...store().providers.values()].find((p) => p.status === 'available')!
  store().providers.set(repl.id, { ...repl, lastLocationAt: new Date().toISOString() })

  reassignRequest(a.id)
  const ra = store().requests.get(a.id)!
  const rb = store().requests.get(b.id)!
  expect(ra.provider!.id).not.toBe(old.id)
  expect(rb.provider!.id).toBe(ra.provider!.id) // stop 2 moved with stop 1
  const owner = store().providers.get(ra.provider!.id)!
  expect(owner.activeRequestId).toBe(a.id)
  expect(owner.batchRequestIds).toContain(b.id)
  expect(store().providers.get(old.id)!.phase).toBe('offline')
})

it('an offline provider is never dispatched and recovers to available', () => {
  const p = [...store().providers.values()].find((x) => x.status === 'available')!
  store().providers.set(p.id, { ...p, status: 'offline', phase: 'offline', activeRequestId: null })
  let recovered = false
  for (let i = 0; i < 40; i++) {
    tick()
    const cur = store().providers.get(p.id)!
    if (cur.phase === 'offline') expect(cur.activeRequestId).toBeNull()
    if (cur.phase !== 'offline') recovered = true
  }
  expect(recovered).toBe(true)
})

it('merchant-created request starts pending, priced and zoned; invalid coords rejected', async () => {
  const { createRequest } = await import('@/server/requests')
  const r = createRequest({ customerName: 'Test Merchant', pickup: { lat: 30.05, lng: 31.24 }, destination: { lat: 30.07, lng: 31.28 } })
  expect(r.status).toBe('pending'); expect(r.provider).toBeNull(); expect(r.priceEgp).toBeGreaterThan(0); expect(r.zone).toBeTruthy()
  expect(() => createRequest({ customerName: 'X', pickup: { lat: 0, lng: 0 }, destination: { lat: 30.07, lng: 31.28 } })).toThrow()
})

it('deliveries counter is not double-counted in fairness/reports', async () => {
  const { deliveriesOf } = await import('@/server/requests')
  for (const p of store().providers.values()) expect(deliveriesOf(p.id)).toBe(p.deliveriesToday)
})

it('seed has at most one SLA breach beside available couriers', () => {
  expect(summary().slaBreaches).toBeLessThanOrEqual(1)
})
