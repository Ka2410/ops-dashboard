import { NextResponse } from 'next/server'
import { requireUser } from '@/server/auth'
import { route } from '@/server/http'
export const GET = route((req) => NextResponse.json({ data: requireUser(req) }))
