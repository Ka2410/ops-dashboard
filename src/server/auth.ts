import 'server-only'
import type { NextRequest } from 'next/server'
import type { Role } from '@/shared/types'
import { HttpError } from './http'

export const COOKIE = 'session'
export const ttlSeconds = () => Math.min(60 * 60 * 24 * 7, Math.max(60, Number(process.env.SESSION_TTL_SECONDS) || 60 * 60 * 12))

// synthetic test accounts only
const USERS: { email: string; password: string; role: Role }[] = [
  { email: 'admin@example.com', password: 'Admin123!', role: 'admin' },
  { email: 'viewer@example.com', password: 'Viewer123!', role: 'viewer' },
]
export type SessionUser = { email: string; role: Role }
type Session = SessionUser & { expiresAt: number }
const g = globalThis as typeof globalThis & { __sessions?: Map<string, Session> }
const sessions = (g.__sessions ??= new Map())

export function login(email: string, password: string) {
  const normalized = email.trim().toLowerCase()
  const u = USERS.find((x) => x.email === normalized && x.password === password)
  if (!u) throw new HttpError(401, 'BAD_CREDENTIALS', 'Wrong email or password')
  const id = crypto.randomUUID()
  sessions.set(id, { email: u.email, role: u.role, expiresAt: Date.now() + ttlSeconds() * 1000 })
  return { id, user: { email: u.email, role: u.role } }
}

export const logout = (id?: string) => { if (id) sessions.delete(id) }

export function requireUser(req: NextRequest, role?: Role): SessionUser {
  const id = req.cookies.get(COOKIE)?.value ?? ''
  const s = sessions.get(id)
  if (!s || s.expiresAt <= Date.now()) { sessions.delete(id); throw new HttpError(401, 'UNAUTHENTICATED', 'Session missing or expired') }
  if (role && s.role !== role) throw new HttpError(403, 'FORBIDDEN', 'Your role cannot do this')
  s.expiresAt = Date.now() + ttlSeconds() * 1000 // sliding renewal: active users stay signed in
  return { email: s.email, role: s.role }
}

export function userFromId(id?: string): SessionUser | null {
  const s = sessions.get(id ?? '')
  if (!s || s.expiresAt <= Date.now()) { if (id) sessions.delete(id); return null }
  s.expiresAt = Date.now() + ttlSeconds() * 1000 // sliding renewal
  return { email: s.email, role: s.role }
}
