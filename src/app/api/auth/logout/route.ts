import { NextResponse } from 'next/server'
import { COOKIE, logout, userFromId } from '@/server/auth'
import { logAudit } from '@/server/store'
import { assertOrigin, route } from '@/server/http'
export const POST = route((req) => {
  assertOrigin(req)
  const user = userFromId(req.cookies.get(COOKIE)?.value)
  logout(req.cookies.get(COOKIE)?.value)
  if (user) logAudit(user.email, 'logout', user.email, `Signed out (${user.role})`)
  const res = NextResponse.json({ data: null })
  res.cookies.delete(COOKIE)
  return res
})
