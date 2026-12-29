import { NextResponse } from 'next/server'
import { route } from '@/server/http'
import { getRequest } from '@/server/requests'
import { store, COMPANY_NAME } from '@/server/store'
// Public tracking: status/courier/ETA/timeline only, no customer PII.
export const GET = route<{ params: Promise<{ id: string }> }>(async (_req, ctx) => {
  const r = getRequest((await ctx.params).id)
  const p = r.provider ? store().providers.get(r.provider.id) : null
  // Stage label distinguishes courier-en-route from in-transit after
  // pickup: status alone stayed 'Accepted' for the whole journey.
  const stage = r.status === 'completed' ? 'Delivered'
    : r.status === 'cancelled' ? 'Cancelled'
    : r.status === 'pending' ? 'Pending — waiting for a courier'
    : r.pickedUpAt ? 'In transit — picked up, on the way to you'
    : 'Courier assigned — heading to pickup'
  return NextResponse.json({ data: { id: r.id, status: r.status, stage,
    provider: r.provider ? { name: r.provider.name, phase: r.status === 'accepted' ? p?.phase ?? null : null } : null,
    etaMinutes: r.etaMinutes ?? null, etaLow: r.etaLow ?? null, etaHigh: r.etaHigh ?? null,
    createdAt: r.createdAt, acceptedAt: r.acceptedAt, pickedUpAt: r.pickedUpAt, completedAt: r.completedAt, cancelledAt: r.cancelledAt,
    company: COMPANY_NAME } }) // proof code stays authenticated-only
})
