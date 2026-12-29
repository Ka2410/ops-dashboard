import { NextRequest } from 'next/server'
import { beforeEach, expect, it } from 'vitest'
import { POST as cancel } from '@/app/api/requests/[id]/cancel/route'
import { GET as list } from '@/app/api/requests/route'
import { login } from '@/server/auth'
import { resetStore } from '@/server/store'

const req = (url: string, session?: string, method = 'GET') =>
  new NextRequest(`http://localhost${url}`, {
    method,
    headers: { host: 'localhost', origin: 'http://localhost', ...(session && { cookie: `session=${session}` }) },
  })
const admin = () => login('admin@example.com', 'Admin123!').id
const viewer = () => login('viewer@example.com', 'Viewer123!').id
const doCancel = (id: string, s?: string) =>
  cancel(req(`/api/requests/${id}/cancel`, s, 'POST'), { params: Promise.resolve({ id }) })

beforeEach(resetStore)

it('lets an admin cancel a pending request, only once', async () => {
  const s = admin()
  expect((await doCancel('REQ-1001', s)).status).toBe(200)
  expect((await doCancel('REQ-1001', s)).status).toBe(409)
})
it('rejects unauthorized or unknown cancellation', async () => {
  expect((await doCancel('REQ-1001')).status).toBe(401)
  expect((await doCancel('REQ-1001', viewer())).status).toBe(403)
  expect((await doCancel('REQ-9999', admin())).status).toBe(404)
})
it('filters by status and paginates', async () => {
  const body = await (await list(req('/api/requests?status=pending&page=2', admin()), undefined)).json()
  expect(body.meta).toMatchObject({ total: 12, totalPages: 2 })
  expect(body.data).toHaveLength(2)
})
it('returns 400 for an invalid query', async () => {
  expect((await list(req('/api/requests?page=0', admin()), undefined)).status).toBe(400)
})
