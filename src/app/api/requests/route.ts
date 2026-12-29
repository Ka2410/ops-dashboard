import { NextResponse } from 'next/server'
import { requireUser } from '@/server/auth'
import { assertOrigin } from '@/server/http'
import { route } from '@/server/http'
import { createRequest, listRequests } from '@/server/requests'
export const GET = route((req) => {
  requireUser(req)
  return NextResponse.json(listRequests(req.nextUrl.searchParams))
})
export const POST = route(async (req) => {
  const user = requireUser(req, 'admin')
  assertOrigin(req)
  return NextResponse.json({ data: createRequest(await req.json().catch(() => null), user.email) }, { status: 201 })
})
