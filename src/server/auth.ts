import 'server-only'
import { createHmac, timingSafeEqual } from 'node:crypto'
import type { NextRequest } from 'next/server'
import type { Role } from '@/shared/types'
import { HttpError } from './errors'

export const COOKIE = 'session'
export const ttlSeconds = () => Math.min(60 * 60 * 24 * 7, Math.max(60, Number(process.env.SESSION_TTL_SECONDS) || 60 * 60 * 12))

// synthetic test accounts only
const USERS: { email: string; password: string; role: Role }[] = [
  { email: 'admin@example.com', password: 'Admin123!', role: 'admin' },
  { email: 'viewer@example.com', password: 'Viewer123!', role: 'viewer' },
]
export type SessionUser = { email: string; role: Role }

/**
 * Stateless signed session cookie: `v1.<base64url payload>.<base64url HMAC-SHA256>`.
 * Nothing is stored server-side, so any serverless instance can verify a
 * session issued by another instance (the in-memory session map broke login
 * on Vercel, where consecutive requests land on different instances).
 *
 * The signing secret comes from SESSION_SECRET. The fallback below is a
 * documented dev-only value so local runs and the public demo work with zero
 * setup; production deployments must set a real SESSION_SECRET (see README).
 */
const DEV_FALLBACK_SECRET = 'dev-only-session-secret-change-me-in-production'
const secret = () => process.env.SESSION_SECRET || DEV_FALLBACK_SECRET

type Payload = { sub: string; role: Role; iat: number; exp: number }
const b64url = (data: string | Buffer) => Buffer.from(data).toString('base64url')
const sign = (body: string) => createHmac('sha256', secret()).update(body).digest()
/** Signed opaque payload (manual-action journal cookie), same HMAC as sessions. */
export function signPayload(value: unknown): string {
  const body = `j1.${b64url(JSON.stringify(value))}`
  return `${body}.${b64url(sign(body))}`
}
export function verifyPayload<T>(token?: string | null): T | null {
  if (!token) return null
  const parts = token.split('.')
  if (parts.length !== 3 || parts[0] !== 'j1') return null
  let given: Buffer
  try { given = Buffer.from(parts[2], 'base64url') } catch { return null }
  const expected = sign(`${parts[0]}.${parts[1]}`)
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null
  try { return JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8')) as T } catch { return null }
}

export function issueToken(user: SessionUser, nowSeconds = Math.floor(Date.now() / 1000)): string {
  const payload: Payload = { sub: user.email, role: user.role, iat: nowSeconds, exp: nowSeconds + ttlSeconds() }
  const body = `v1.${b64url(JSON.stringify(payload))}`
  return `${body}.${b64url(sign(body))}`
}

export function verifyToken(token?: string | null, nowSeconds = Math.floor(Date.now() / 1000)): SessionUser | null {
  if (!token) return null
  const parts = token.split('.')
  if (parts.length !== 3 || parts[0] !== 'v1') return null
  const body = `${parts[0]}.${parts[1]}`
  let given: Buffer
  try { given = Buffer.from(parts[2], 'base64url') } catch { return null }
  const expected = sign(body)
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null
  let payload: Payload
  try { payload = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8')) } catch { return null }
  if (typeof payload?.sub !== 'string' || typeof payload?.exp !== 'number' || typeof payload?.iat !== 'number') return null
  if (payload.exp <= nowSeconds || payload.iat > nowSeconds + 60) return null // expired, or issued in the future
  // Role comes from the account record, never trusted from the token alone.
  const user = USERS.find((u) => u.email === payload.sub)
  if (!user || user.role !== payload.role) return null
  return { email: user.email, role: user.role }
}

/** Sliding renewal: a fresh token for a still-valid one, else null. */
export function renewToken(token?: string | null): string | null {
  const user = verifyToken(token)
  return user ? issueToken(user) : null
}

export function cookieOptions() {
  return {
    httpOnly: true,
    sameSite: 'lax' as const,
    path: '/',
    maxAge: ttlSeconds(),
    // Secure behind HTTPS in production; COOKIE_SECURE=false opts out
    // (e.g. local `next start` over plain http), =true forces it anywhere.
    secure: process.env.COOKIE_SECURE === 'true' ||
      (process.env.NODE_ENV === 'production' && process.env.COOKIE_SECURE !== 'false'),
  }
}

export function login(email: string, password: string) {
  const normalized = email.trim().toLowerCase()
  const u = USERS.find((x) => x.email === normalized && x.password === password)
  if (!u) throw new HttpError(401, 'BAD_CREDENTIALS', 'Wrong email or password')
  const user = { email: u.email, role: u.role }
  return { id: issueToken(user), user }
}

// Stateless: logout clears the cookie (route handler). A copied token stays
// valid until expiry — documented limitation; production would add a
// server-side revocation list.
export const logout = () => {}

export function requireUser(req: NextRequest, role?: Role): SessionUser {
  const user = verifyToken(req.cookies.get(COOKIE)?.value)
  if (!user) throw new HttpError(401, 'UNAUTHENTICATED', 'Session missing or expired')
  if (role && user.role !== role) throw new HttpError(403, 'FORBIDDEN', 'Your role cannot do this')
  return user
}

export function userFromId(token?: string): SessionUser | null {
  return verifyToken(token)
}
