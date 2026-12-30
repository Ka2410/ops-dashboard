import { NextResponse } from 'next/server'
import { COOKIE, cookieOptions, logout } from '@/server/auth'
import { assertOrigin, route } from '@/server/http'
export const POST = route((req) => {
  assertOrigin(req)
  logout()
  const res = NextResponse.json({ data: null })
  // Delete with the same attributes the cookie was set with (path/secure/
  // sameSite), otherwise browsers keep the original session cookie.
  res.cookies.set(COOKIE, '', { ...cookieOptions(), maxAge: 0 })
  return res
})
