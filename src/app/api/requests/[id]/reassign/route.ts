import { NextResponse } from 'next/server'
import { requireUser } from '@/server/auth'
import { assertOrigin, route } from '@/server/http'
import { reassignRequest } from '@/server/requests'
export const POST = route<{ params: Promise<{ id: string }> }>(async (req, ctx) => {
  const user = requireUser(req, 'admin')
  assertOrigin(req)
  return NextResponse.json({ data: reassignRequest((await ctx.params).id, user.email) })
})
