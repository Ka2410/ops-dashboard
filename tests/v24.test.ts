import { NextRequest } from 'next/server'
import { beforeEach, expect, it } from 'vitest'
import { login, signPayload, verifyPayload } from '@/server/auth'
import { demoAnswer, buildSnapshot } from '@/server/copilot'
import { decodeJournal, encodeJournal } from '@/server/http'
import { assignNearest } from '@/server/requests'
import { buildWorld, worldClock } from '@/server/simulator'
import { applyJournalAction } from '@/server/requests'
import { resetStore, store, type JournalAction } from '@/server/store'
import { GET as audit } from '@/app/api/audit/route'
import { GET as preview } from '@/app/api/preview/route'
import { GET as summaryRoute } from '@/app/api/requests/summary/route'
import { GET as list } from '@/app/api/requests/route'
import { GET as track } from '@/app/api/track/[id]/route'

const admin = () => login('admin@example.com', 'Admin123!').id
const req = (url: string, cookie?: string) => new NextRequest(`http://localhost${url}`, {
  headers: { host: 'localhost', origin: 'http://localhost', ...(cookie && { cookie }) },
})
beforeEach(resetStore)

it('v24: assign with no eligible courier is an honest 409, never false success', () => {
  for (const p of store().providers.values())
    store().providers.set(p.id, { ...p, status: 'busy', phase: 'delivering', activeRequestId: 'REQ-X', lastLocationAt: new Date().toISOString() })
  const pending = [...store().requests.values()].find((r) => r.status === 'pending')!
  expect(() => assignNearest(pending.id)).toThrow(/No courier can take this/)
  expect(store().requests.get(pending.id)?.status).toBe('pending')
})

it('v24: legacy polluted journal cannot pollute audit with foreign IDs or chatter', async () => {
  const { tick } = worldClock()
  const legacy = [
    { tick: tick + 5000, type: 'audit', actor: 'admin@example.com', audit: { action: 'assign', entityId: 'REQ-3777', detail: 'future ghost' } },
    { tick: 1, type: 'audit', actor: 'admin@example.com', audit: { action: 'login', entityId: 'admin@example.com', detail: 'Signed in' } },
    { tick: 1, type: 'audit', actor: 'admin@example.com', audit: { action: 'login', entityId: 'admin@example.com', detail: 'Signed in' } },
    { tick: 1, type: 'audit', actor: 'admin@example.com', audit: { action: 'copilot.question', entityId: '-', detail: 'q' } },
    { tick: tick + 5000, type: 'cancel', id: 'REQ-3799', actor: 'admin@example.com' },
  ]
  const cookie = `session=${admin()}; ops-journal=${signPayload(legacy)}`
  const body = await (await audit(req('/api/audit', cookie), undefined)).json()
  const text = JSON.stringify(body.data)
  expect(text).not.toMatch(/REQ-37|login|copilot|future ghost/)
  const keys = body.data.map((e: { at: string; action: string; entityId: string; detail: string }) =>
    `${e.at}:${e.action}:${e.entityId}:${e.detail}`)
  expect(new Set(keys).size).toBe(keys.length) // no duplicate generated events
  for (const e of body.data) expect(e.entityId).not.toMatch(/^REQ-3[7-9]/)
})

it('v24: buildWorld ignores future, foreign-window and audit journal entries', () => {
  const anchor = Date.UTC(2026, 11, 30)
  const journal: JournalAction[] = [
    { tick: 9999, type: 'cancel', id: 'REQ-1036', actor: 'admin@example.com', anchorMs: anchor },
    { tick: 10, type: 'cancel', id: 'REQ-1036', actor: 'admin@example.com', anchorMs: anchor - 6 * 3600_000 },
    { tick: 10, type: 'audit', actor: 'x', audit: { action: 'assign', entityId: 'REQ-3777', detail: 'ghost' } },
  ]
  const w = buildWorld(anchor, 60, journal, applyJournalAction)
  expect(JSON.stringify(w.audit)).not.toMatch(/REQ-3777|ghost/)
})

it('v24: compact journal round-trips and stays inside cookie limits', () => {
  const { anchorMs, tick } = worldClock()
  const journal: JournalAction[] = Array.from({ length: 120 }, (_, i) => ({
    tick: Math.min(tick, i), type: 'cancel' as const, id: `REQ-${1600 + i}`,
    actor: 'admin@example.com', anchorMs,
  }))
  const signed = signPayload(encodeJournal(journal, anchorMs))
  expect(signed.length).toBeLessThan(3500)
  const decoded = decodeJournal(verifyPayload(signed), anchorMs, tick)
  expect(decoded.length).toBe(120)
  expect(decoded[119].id).toBe('REQ-1719')
  // Another window's journal decodes to nothing here.
  expect(decodeJournal(verifyPayload(signed), anchorMs + 6 * 3600_000, tick)).toEqual([])
})

it('v24: copilot answers Arabic in Arabic and explains no-courier assignment failure', () => {
  const snap = buildSnapshot()
  const ar = demoAnswer('إيه أخطر طلب دلوقتي؟', snap)
  expect(ar).toMatch(/أخطر طلب|مفيش طلبات/)
  expect(ar).not.toMatch(/Riskiest request/)
  const noneFree = { ...snap, providersAvailable: 0, providersBusy: 10, couriersEnRoute: 8 }
  const summary = demoAnswer('Daily summary', noneFree)
  expect(summary).toMatch(/waiting for a free courier/)
  expect(summary).not.toMatch(/Assign the best provider/)
  const arSummary = demoAnswer('ملخص اليوم', noneFree)
  expect(arSummary).toMatch(/مستني مندوب يفضى|في الطريق/)
})

it('v24: login preview stats equal the board summary snapshot', async () => {
  const cookie = `session=${admin()}`
  const p = await (await preview(req('/api/preview'), undefined)).json()
  const s = await (await summaryRoute(req('/api/requests/summary', cookie), undefined)).json()
  expect(p.data.pending).toBe(s.data.pending)
  expect(p.data.deliveredToday).toBe(s.data.deliveriesToday)
  expect(p.data.couriersLive).toBeGreaterThan(0)
  expect(p.data.couriersLive).toBeLessThanOrEqual(p.data.couriersTotal)
})

it('v24: tracking stage distinguishes en-route-to-pickup from in transit', async () => {
  const cookie = `session=${admin()}`
  const body = await (await list(req('/api/requests?status=accepted&pageSize=50', cookie), undefined)).json()
  const picked = body.data.find((r: { pickedUpAt: string | null }) => r.pickedUpAt)
  const notPicked = body.data.find((r: { pickedUpAt: string | null }) => !r.pickedUpAt)
  if (picked) {
    const t = await (await track(req(`/api/track/${picked.id}`), { params: Promise.resolve({ id: picked.id }) })).json()
    expect(t.data.stage).toMatch(/In transit/)
  }
  if (notPicked) {
    const t = await (await track(req(`/api/track/${notPicked.id}`), { params: Promise.resolve({ id: notPicked.id }) })).json()
    expect(t.data.stage).toMatch(/heading to pickup/)
  }
  expect(picked || notPicked).toBeTruthy()
})
