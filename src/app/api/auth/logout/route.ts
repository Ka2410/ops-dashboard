import { NextResponse } from 'next/server'
import { COOKIE, logout } from '@/server/auth'
import { assertOrigin, route } from '@/server/http'
export const POST = route((req) => {
  assertOrigin(req)
  logout(req.cookies.get(COOKIE)?.value)
  const res = NextResponse.json({ data: null })
  res.cookies.delete(COOKIE)
  return res
})
