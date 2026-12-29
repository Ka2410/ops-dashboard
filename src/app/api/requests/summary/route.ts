import { NextResponse } from 'next/server'
import { requireUser } from '@/server/auth'
import { route } from '@/server/http'
import { summary } from '@/server/requests'
export const GET = route((req) => {
  requireUser(req)
  return NextResponse.json({ data: summary() })
})
