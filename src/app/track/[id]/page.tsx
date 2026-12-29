'use client'
import { useQuery } from '@tanstack/react-query'
import { use } from 'react'
import { api, ApiError } from '@/lib/api'

type Track = { id: string; status: string; company: string; etaLow: number | null; etaHigh: number | null
  provider: { name: string; phase: string | null } | null; createdAt: string; acceptedAt: string | null
  pickedUpAt: string | null; completedAt: string | null; cancelledAt: string | null; proofCode: string | null }
export default function TrackPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params)
  const q = useQuery({ queryKey: ['track', id], queryFn: () => api<{ data: Track }>(`/api/track/${id}`),
    refetchInterval: (query) => ['completed', 'cancelled'].includes(query.state.data?.data.status ?? '') ? false : 5000 })
  const d = q.data?.data
  return (
    <main className="warm-panel flex min-h-dvh items-start justify-center px-4 sm:items-center" style={{paddingTop:'calc(var(--safe-t) + 20px)',paddingBottom:'calc(var(--safe-b) + 20px)'}}>
      <section className="glass w-full max-w-md rounded-[28px] p-5 shadow-(--shadow-float) min-[400px]:p-6" aria-label="Shipment tracking">
        <p className="text-xs font-bold tracking-widest text-(--muted) uppercase">{d?.company ?? 'OpsBoard Logistics'}</p>
        <h1 className="mt-1 text-[24px] leading-7 font-extrabold break-words min-[400px]:text-[28px] min-[400px]:leading-8 tracking-[-0.02em]">Track {id}</h1>
        {q.isPending && <p role="status" className="mt-4 text-sm text-(--muted)">Loading…</p>}
        {q.isError && (
          <p role="alert" className="mt-4 text-sm text-red-600">
            {q.error instanceof ApiError && q.error.status === 404
              ? 'We could not find this shipment. Check the link and try again.'
              : <>Tracking is temporarily unavailable.{' '}
                  <button className="inline-flex min-h-11 items-center px-2 font-semibold underline" onClick={() => q.refetch()}>Retry</button></>}
          </p>
        )}
        {d && <>
          <p className="mt-4 text-lg font-bold capitalize break-words">{d.status}{d.provider ? ` · ${d.provider.name}` : ''}</p>
          {d.etaLow && d.status === 'accepted' && <p className="mt-1 text-sm text-(--muted)">Estimated arrival in {d.etaLow}–{d.etaHigh} min</p>}
          <ol className="mt-5 flex flex-col gap-1 text-sm">
            {[['Request created', d.createdAt], ['Courier assigned', d.acceptedAt], ['Picked up', d.pickedUpAt], d.status === 'cancelled' ? ['Cancelled', d.cancelledAt] : ['Delivered', d.completedAt]].map(([label, at]) => (
              <li key={label as string} className="flex min-h-11 items-center gap-3">
                <span aria-hidden className={`h-3 w-3 rounded-full ${at ? 'bg-(--accent)' : 'bg-(--border)'}`} />
                <span className="flex-1 font-medium">{label}</span>
                <span className="text-xs text-(--muted)">{at ? new Date(at as string).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }) : '—'}</span>
              </li>))}
          </ol>
          {d.proofCode && <p className="mt-5 rounded-[20px] bg-(--chip) px-4 py-3 text-center text-sm">Proof of delivery code <strong>{d.proofCode}</strong></p>}
        </>}
      </section>
    </main>
  )
}
