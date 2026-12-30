'use client'
import { useQuery } from '@tanstack/react-query'
import { use, useEffect } from 'react'
import Link from 'next/link'
import { ArrowLeft, Package } from 'lucide-react'
import { api, ApiError } from '@/lib/api'

type Track = { id: string; status: string; stage?: string; company: string; etaLow: number | null; etaHigh: number | null
  provider: { name: string; phase: string | null } | null; createdAt: string; acceptedAt: string | null
  pickedUpAt: string | null; completedAt: string | null; cancelledAt: string | null }
export default function TrackPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params)
  const q = useQuery({ queryKey: ['track', id], queryFn: () => api<{ data: Track }>(`/api/track/${id}`),
    refetchInterval: (query) => ['completed', 'cancelled'].includes(query.state.data?.data.status ?? '') ? false : 5000 })
  useEffect(() => { let bc: BroadcastChannel | undefined
    try { bc = new BroadcastChannel('ops-journal'); bc.onmessage = () => void q.refetch() } catch {}
    const on = () => void q.refetch(); addEventListener('ops-journal-changed', on)
    return () => { bc?.close(); removeEventListener('ops-journal-changed', on) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  const d = q.data?.data
  return (
    <main className="warm-panel flex min-h-dvh items-start justify-center px-4 sm:items-center" style={{paddingTop:'calc(var(--safe-t) + 20px)',paddingBottom:'calc(var(--safe-b) + 20px)'}}>
      <section className="glass w-full max-w-md rounded-[28px] p-5 shadow-(--shadow-float) min-[400px]:p-6" aria-label="Shipment tracking">
        <Link href="/" className="inline-flex min-h-11 items-center gap-1.5 rounded-full bg-(--chip) px-3.5 text-[13px] font-bold text-(--text) active:scale-[.98]"><ArrowLeft size={16} aria-hidden /> Back to board</Link>
        <p className="mt-3 flex items-center gap-2 text-xs font-bold text-(--muted)"><Package size={15} aria-hidden /> {d?.company ?? 'OpsBoard Logistics'}</p>
        <h1 className="mt-1 text-[24px] leading-7 font-extrabold break-words min-[400px]:text-[28px] min-[400px]:leading-8 tracking-[-0.02em]">Track {id}</h1>
        {q.isPending && (
          <div role="status" aria-label="Loading tracking" className="mt-4 flex flex-col gap-3">
            <div className="skeleton h-6 w-36 rounded-full" />
            <div className="skeleton h-4 w-full rounded-full" />
            <div className="skeleton h-4 w-2/3 rounded-full" />
          </div>
        )}
        {q.isError && (
          <p role="alert" className="mt-4 text-sm text-(--danger-text)">
            {q.error instanceof ApiError && q.error.status === 404
              ? 'We could not find this shipment. Check the link and try again.'
              : <>Tracking is temporarily unavailable.{' '}
                  <button className="inline-flex min-h-11 items-center px-2 font-semibold underline" onClick={() => q.refetch()}>Retry</button></>}
          </p>
        )}
        {d && <>
          <div className="mt-4 flex flex-wrap items-center gap-2">
            <span className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-[13px] font-extrabold capitalize ${d.status==='completed'?'tone-completed':d.status==='cancelled'?'tone-cancelled':d.status==='accepted'?'tone-accepted':'tone-pending'}`}>
              <span className="h-2 w-2 rounded-full bg-current" aria-hidden />{d.stage ?? d.status}</span>
            {d.provider && <span className="rounded-full bg-(--chip) px-3 py-1.5 text-[13px] font-bold">{d.provider.name}</span>}
          </div>
          {d.etaLow && d.status === 'accepted' && <p className="mt-1 text-sm text-(--muted)">Estimated arrival at your destination in {d.etaLow}–{d.etaHigh} min, updated from the courier live position.</p>}
          <ol className="mt-5 flex flex-col gap-1 text-sm">
            {[['Request created', d.createdAt], ['Courier assigned', d.acceptedAt], ['Picked up — in transit', d.pickedUpAt], d.status === 'cancelled' ? ['Cancelled', d.cancelledAt] : ['Delivered', d.completedAt]].map(([label, at], i, arr) => (
              <li key={label as string} className="relative flex min-h-12 items-center gap-3 pb-1">
                {i < arr.length - 1 && <span aria-hidden className={`absolute top-8 left-[5px] h-[calc(100%-14px)] w-0.5 rounded-full ${at ? 'bg-(--accent)/45' : 'bg-(--border)'}`} />}
                <span aria-hidden className={`relative h-3 w-3 shrink-0 rounded-full ring-4 ${at ? 'bg-(--accent) ring-(--accent)/15' : 'bg-(--border) ring-transparent'}`} />
                <span className="flex-1 font-medium">{label}</span>
                <span className="text-xs text-(--muted)">{at ? new Date(at as string).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }) : '—'}</span>
              </li>))}
          </ol>
        </>}
      </section>
    </main>
  )
}
