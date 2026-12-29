import { NextResponse } from 'next/server'
import { requireUser } from '@/server/auth'
import { route } from '@/server/http'
import { store } from '@/server/store'
export const GET = route((req) => {
  requireUser(req)
  return NextResponse.json({ data: [...store().providers.values()] })
})
