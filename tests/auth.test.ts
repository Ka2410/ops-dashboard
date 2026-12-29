import { NextRequest } from 'next/server'
import { expect, it } from 'vitest'
import { issueToken, login, renewToken, requireUser, userFromId, verifyToken } from '@/server/auth'
import { GET as me } from '@/app/api/auth/me/route'

const req = (session?: string) =>
  new NextRequest('http://localhost/api/auth/me', {
    headers: { host: 'localhost', ...(session && { cookie: `session=${session}` }) },
  })

it('issues a stateless signed token that verifies without server storage', () => {
  const { id, user } = login('admin@example.com', 'Admin123!')
  expect(id.split('.')).toHaveLength(3)
  expect(verifyToken(id)).toEqual(user)
  expect(userFromId(id)).toEqual(user)
  expect(requireUser(req(id), 'admin')).toEqual(user)
})

it('rejects a tampered payload (role escalation attempt)', () => {
  const { id } = login('viewer@example.com', 'Viewer123!')
  const [v, payload, sig] = id.split('.')
  const forged = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'))
  forged.role = 'admin'
  const tampered = `${v}.${Buffer.from(JSON.stringify(forged)).toString('base64url')}.${sig}`
  expect(verifyToken(tampered)).toBeNull()
  expect(() => requireUser(req(tampered), 'admin')).toThrowError(expect.objectContaining({ status: 401 }))
})

it('rejects a tampered signature and garbage tokens', () => {
  const { id } = login('admin@example.com', 'Admin123!')
  const [v, payload, sig] = id.split('.')
  const flipped = sig.slice(0, 4) + (sig[4] === 'A' ? 'B' : 'A') + sig.slice(5)
  expect(verifyToken(`${v}.${payload}.${flipped}`)).toBeNull()
  expect(verifyToken('not-a-token')).toBeNull()
  expect(verifyToken('')).toBeNull()
  expect(verifyToken(undefined)).toBeNull()
})

it('rejects an expired token', () => {
  const past = Math.floor(Date.now() / 1000) - 13 * 60 * 60 // issued 13h ago, TTL 12h
  const expired = issueToken({ email: 'admin@example.com', role: 'admin' }, past)
  expect(verifyToken(expired)).toBeNull()
  expect(renewToken(expired)).toBeNull()
  expect(() => requireUser(req(expired))).toThrowError(expect.objectContaining({ status: 401 }))
})

it('keeps role enforcement: viewer cannot pass an admin check', () => {
  const { id } = login('viewer@example.com', 'Viewer123!')
  expect(() => requireUser(req(id), 'admin')).toThrowError(expect.objectContaining({ status: 403 }))
})

it('sliding renewal re-issues the cookie on authenticated API use', async () => {
  const { id } = login('admin@example.com', 'Admin123!')
  const res = await me(req(id), undefined)
  expect(res.status).toBe(200)
  const setCookie = res.headers.get('set-cookie') ?? ''
  expect(setCookie).toContain('session=v1.')
  expect(setCookie.toLowerCase()).toContain('httponly')
  const renewed = /session=([^;]+)/.exec(setCookie)![1]
  expect(verifyToken(renewed)).toEqual({ email: 'admin@example.com', role: 'admin' })
})
