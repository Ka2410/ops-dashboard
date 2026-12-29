import { NextResponse } from 'next/server'
import { z } from 'zod'
import { COOKIE, login, ttlSeconds } from '@/server/auth'
import { assertOrigin, HttpError, route } from '@/server/http'
import { logAudit } from '@/server/store'

const body = z.object({ email: z.string().trim().toLowerCase().pipe(z.email()), password: z.string().min(1) })

export const POST = route(async (req) => {
  assertOrigin(req)
  const parsed = body.safeParse(await req.json().catch(() => null))
  if (!parsed.success) throw new HttpError(400, 'INVALID_BODY', 'Email and password are required')
  const { id, user } = login(parsed.data.email, parsed.data.password)
  logAudit(user.email, 'login', user.email, `Signed in as ${user.role}`)
  const res = NextResponse.json({ data: user })
  res.cookies.set(COOKIE, id, {
    httpOnly: true, sameSite: 'lax', path: '/', maxAge: ttlSeconds(),
    secure: process.env.COOKIE_SECURE === 'true',
  })
  return res
})
