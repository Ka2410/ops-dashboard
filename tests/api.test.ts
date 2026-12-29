import { NextRequest } from 'next/server'
import { beforeEach, expect, it } from 'vitest'
import { POST as cancel } from '@/app/api/requests/[id]/cancel/route'
import { GET as list } from '@/app/api/requests/route'
import { login } from '@/server/auth'
import { resetStore, store } from '@/server/store'
const pendingId = async () => {
  const body = await (await list(req('/api/requests?status=pending&pageSize=1', admin()), undefined)).json()
  return body.data[0].id as string
}

let journal = ''
const req = (url: string, session?: string, method = 'GET') =>
  new NextRequest(`http://localhost${url}`, {
    method,
    headers: { host: 'localhost', origin: 'http://localhost',
      ...(session && { cookie: `session=${session}${journal ? `; ops-journal=${journal}` : ''}` }) },
  })
const keepJournal = (res: Response) => {
  const m = res.headers.get('set-cookie')?.match(/ops-journal=([^;]+)/)
  if (m) journal = m[1]
  return res
}
const admin = () => login('admin@example.com', 'Admin123!').id
const viewer = () => login('viewer@example.com', 'Viewer123!').id
const doCancel = (id: string, s?: string) =>
  cancel(req(`/api/requests/${id}/cancel`, s, 'POST'), { params: Promise.resolve({ id }) })

beforeEach(() => { resetStore(); journal = '' })

it('lets an admin cancel a pending request, only once', async () => {
  const s = admin(); const id = await pendingId()
  expect(keepJournal(await doCancel(id, s)).status).toBe(200)
  expect((await doCancel(id, s)).status).toBe(409)
})
it('rejects unauthorized or unknown cancellation', async () => {
  expect((await doCancel(await pendingId())).status).toBe(401)
  expect((await doCancel(await pendingId(), viewer())).status).toBe(403)
  expect((await doCancel('REQ-9999', admin())).status).toBe(404)
})
it('filters by status and paginates', async () => {
  const body = await (await list(req('/api/requests?status=pending&page=2', admin()), undefined)).json()
  expect(body.meta.total).toBeGreaterThan(0)
  expect(body.meta.totalPages).toBe(Math.ceil(body.meta.total / 10))
  expect(body.data.length).toBe(Math.max(0, Math.min(10, body.meta.total - 10)))
})
it('returns 400 for an invalid query', async () => {
  expect((await list(req('/api/requests?page=0', admin()), undefined)).status).toBe(400)
})

import { POST as assign } from '@/app/api/requests/[id]/assign-nearest/route'
const doAssign = (id: string, s?: string) =>
  assign(req(`/api/requests/${id}/assign-nearest`, s, 'POST'), { params: Promise.resolve({ id }) })

it('lets an admin assign the nearest provider to a pending request, only once', async () => {
  const s = admin(); const id = await pendingId()
  const res = keepJournal(await doAssign(id, s))
  expect(res.status).toBe(200)
  const body = await res.json()
  expect(body.data.status).toBe('accepted')
  expect(body.data.provider).not.toBeNull()
  expect((await doAssign(id, s)).status).toBe(409)
})
it('rejects unauthorized assignment', async () => {
  expect((await doAssign(await pendingId())).status).toBe(401)
  expect((await doAssign(await pendingId(), viewer())).status).toBe(403)
  expect((await doAssign('REQ-9999', admin())).status).toBe(404)
})
