import { NextResponse } from 'next/server'
import { route } from '@/server/http'
import { getRequest } from '@/server/requests'
import { store, COMPANY_NAME } from '@/server/store'
// Public tracking: status/courier/ETA/timeline only, no customer PII.
export const GET = route<{ params: Promise<{ id: string }> }>(async (_req, ctx) => {
  const r = getRequest((await ctx.params).id)
  const p = r.provider ? store().providers.get(r.provider.id) : null
  return NextResponse.json({ data: { id: r.id, status: r.status, pickup: r.pickup, destination: r.destination,
    provider: r.provider ? { name: r.provider.name, location: p?.location ?? null, phase: p?.phase ?? null } : null,
    etaMinutes: r.etaMinutes ?? null, etaLow: r.etaLow ?? null, etaHigh: r.etaHigh ?? null,
    createdAt: r.createdAt, acceptedAt: r.acceptedAt, pickedUpAt: r.pickedUpAt, completedAt: r.completedAt,
    proofCode: r.status === 'completed' ? r.proofCode ?? null : null, company: COMPANY_NAME } })
})
