import { NextResponse } from 'next/server'
import { requireUser } from '@/server/auth'
import { route } from '@/server/http'
import { getRequest } from '@/server/requests'
export const GET = route<{ params: Promise<{ id: string }> }>(async (req, ctx) => {
  requireUser(req)
  return NextResponse.json({ data: getRequest((await ctx.params).id) })
})
