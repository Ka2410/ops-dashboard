'use client'
import { useQuery } from '@tanstack/react-query'
import { useEffect, useState } from 'react'
import { mergeList } from '@/features/live/merge'
import { api } from '@/lib/api'
import type { Provider } from '@/shared/types'

const x = (lng: number) => ((lng - 31.18) / 0.09) * 100
const y = (lat: number) => ((30.11 - lat) / 0.11) * 100

export function ProvidersMap() {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t) }, [])
  const q = useQuery({
    queryKey: ['providers'],
    queryFn: () => api<{ data: Provider[] }>('/api/providers'),
    structuralSharing: (old, next) => ({
      data: mergeList((old as { data: Provider[] } | undefined)?.data, (next as { data: Provider[] }).data),
    }),
  })
  if (q.isPending) return <p role="status">Loading…</p>
  if (!q.data) return <p role="alert">Could not load providers. <button className="underline" onClick={() => q.refetch()}>Retry</button></p>
  if (!q.data.data.length) return <p>No providers.</p>
  const stale = (p: Provider) => now - Date.parse(p.lastLocationAt) > 15_000
  return (
    <div className="grid gap-4 md:grid-cols-2">
      <svg viewBox="-5 -5 110 110" role="img" aria-label="Provider positions; details are in the list" className="w-full rounded border">
        {q.data.data.map((p) => (
          <g key={p.id} transform={`translate(${x(p.location.lng)} ${y(p.location.lat)})`} opacity={stale(p) ? 0.4 : 1}>
            <circle r="2" className={p.status === 'busy' ? 'fill-orange-500' : 'fill-green-600'} />
            <text y="-3" textAnchor="middle" fontSize="3" className="fill-current">{p.id}</text>
          </g>
        ))}
      </svg>
      <ul className="text-sm">
        {q.data.data.map((p) => (
          <li key={p.id} className="border-b py-1">
            <strong>{p.id}</strong> {p.name}: {p.status}, updated {new Date(p.lastLocationAt).toLocaleTimeString('en-GB')}
            {stale(p) && <span className="ml-2 rounded border px-1">Stale location</span>}
          </li>
        ))}
      </ul>
    </div>
  )
}
