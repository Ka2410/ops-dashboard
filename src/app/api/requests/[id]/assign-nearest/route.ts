import { NextResponse } from 'next/server'
import { requireUser } from '@/server/auth'
import { assertOrigin, route } from '@/server/http'
import { assignNearest } from '@/server/requests'
export const POST = route<{ params: Promise<{ id: string }> }>(async (req, ctx) => {
  requireUser(req, 'admin')
  assertOrigin(req)
  return NextResponse.json({ data: assignNearest((await ctx.params).id) })
})
