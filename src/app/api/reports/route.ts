import { NextResponse } from 'next/server'
import { requireUser } from '@/server/auth'
import { route } from '@/server/http'
import { deliveriesOf, summary } from '@/server/requests'
import { store } from '@/server/store'
export const GET = route((req) => {
  requireUser(req)
  const s = summary()
  const rows = [['provider', 'status', 'phase', 'deliveries_today', 'rating'],
    ...[...store().providers.values()].map((p) => [p.name, p.status, p.phase, String(deliveriesOf(p.id)), String(p.rating ?? '')]),
    [], ['metric', 'value'], ['pending', String(s.pending)], ['accepted', String(s.accepted)],
    ['completed', String(s.completed)], ['cancelled', String(s.cancelled)], ['sla_breaches', String(s.slaBreaches)]]
  const esc = (v: string) => `"${v.replace(/"/g, '""')}"`
  return new NextResponse(rows.map((r) => r.map(esc).join(',')).join('\n'), {
    headers: { 'content-type': 'text/csv', 'content-disposition': 'attachment; filename="ops-report.csv"' } })
})
