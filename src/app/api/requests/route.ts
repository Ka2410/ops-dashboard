import { NextResponse } from 'next/server'
import { requireUser } from '@/server/auth'
import { route } from '@/server/http'
import { listRequests } from '@/server/requests'
export const GET = route((req) => {
  requireUser(req)
  return NextResponse.json(listRequests(req.nextUrl.searchParams))
})
