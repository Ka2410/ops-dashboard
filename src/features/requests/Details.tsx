'use client'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowLeft } from 'lucide-react'
import Link from 'next/link'
import { useRef } from 'react'
import { mergeList, pickNewer } from '@/features/live/merge'
import { RealMap } from '@/features/providers/RealMap'
import { ReadOnlyPill, StatusBadge, coords, distanceKm, fmtDate, useNow } from '@/features/ui/shared'
import { api, ApiError } from '@/lib/api'
import type { Provider, Role, ServiceRequest } from '@/shared/types'
import { AssignmentExplanation } from '@/features/copilot/Copilot'

export function Details({ id }: { id: string }) {
  const client = useQueryClient()
  const dialog = useRef<HTMLDialogElement>(null)
  const now = useNow(15000)
  const me = useQuery({ queryKey: ['me'], queryFn: () => api<{ data: { role: Role } }>('/api/auth/me') })
  const providers = useQuery({
    queryKey: ['providers'],
    queryFn: () => api<{ data: Provider[] }>('/api/providers'),
    structuralSharing: (old, next) => ({
      data: mergeList((old as { data: Provider[] } | undefined)?.data, (next as { data: Provider[] }).data),
    }),
  })
  const request = useQuery({ queryKey: ['requests', 'detail', id], queryFn: () => api<{ data: ServiceRequest }>(`/api/requests/${id}`),
    structuralSharing: (old, next) => {
      const a = old as { data: ServiceRequest } | undefined, b = next as { data: ServiceRequest }
      return { data: pickNewer(a?.data, b.data) }
    } })
  const action = useMutation({
    mutationFn: async (kind: 'assign-nearest' | 'reassign') => {
      const res = await api<{ data: ServiceRequest }>(`/api/requests/${id}/${kind}`, { method: 'POST' })
      if (res.data.status !== 'accepted' || !res.data.provider)
        throw new Error(`${id} was not assigned — it is still ${res.data.status}. No courier was free; auto-dispatch assigns it when one finishes.`)
      return res
    },
    onSuccess: (res) => { client.setQueryData(['requests', 'detail', id], res) },
    onSettled: () => { void client.invalidateQueries({ queryKey: ['requests'] }); void client.invalidateQueries({ queryKey: ['providers'] }) },
  })
  const cancel = useMutation({
    mutationFn: async () => {
      const res = await api<{ data: ServiceRequest }>(`/api/requests/${id}/cancel`, { method: 'POST' })
      if (res.data.status !== 'cancelled') throw new Error(`${id} was not cancelled — it is ${res.data.status} now.`)
      return res
    },
    onSuccess: (res) => { client.setQueryData(['requests', 'detail', id], res); dialog.current?.close() },
    // refresh after failure too: a 409 means our copy is stale
    onSettled: () => { void client.invalidateQueries({ queryKey: ['requests'] }) },
  })
  if (request.isPending) return (
    <div role="status" aria-label="Loading request details" className="mx-auto flex max-w-3xl flex-col gap-3 p-6">
      <div className="skeleton h-6 w-48 rounded-full" />
      <div className="skeleton h-4 w-full rounded-full" />
      <div className="skeleton h-4 w-2/3 rounded-full" />
      <div className="skeleton h-40 w-full rounded-[20px]" />
    </div>
  )
  if (!request.data) return (
    <p role="alert" className="p-6 text-sm">
      {request.error instanceof ApiError && request.error.status === 404 ? 'Request not found.' : 'The request could not be loaded — the connection or session may have dropped. Retry, or go back to the board.'}{' '}
      <button className="font-semibold text-(--accent) hover:underline" onClick={() => request.refetch()}>Retry</button>{' '}
      <Link className="font-semibold text-(--accent) hover:underline" href="/">Back</Link>
    </p>
  )
  const r = request.data.data
  const rows: [string, string][] = [
    ['Pickup', `${fmtDate(r.createdAt)} · ${coords(r.pickup)}`],
    ['Destination', `${fmtDate(r.updatedAt)} · ${coords(r.destination)}`],
    ['Distance', `${distanceKm(r.pickup, r.destination)} km`],
    ['Customer', r.customerName],
    ['Provider', r.provider?.name ?? 'Not assigned yet'],
    ['Created', fmtDate(r.createdAt)],
    ['Updated', fmtDate(r.updatedAt)],
    ['Accepted', fmtDate(r.acceptedAt)],
    ['Completed', fmtDate(r.completedAt)],
    ['Cancelled', fmtDate(r.cancelledAt)],
  ]
  return (
    <div className="px-3 py-3 pb-[calc(var(--tabbar-h)+var(--safe-b)+28px)] md:pb-6 lg:px-4 lg:py-4 lg:pl-1">
      <div className="mx-auto max-w-6xl">
        <Link href="/" className="inline-flex min-h-11 items-center gap-2 rounded-full pr-3 text-sm font-semibold text-(--accent) hover:underline">
          <ArrowLeft size={16} aria-hidden /> Back to board
        </Link>
        <div className="mt-2 flex flex-col lg:mt-4 lg:grid lg:items-start lg:gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)]">
        <article className="warm-panel pop-in relative z-10 order-2 -mt-7 rounded-[28px] border border-(--border)/60 p-5 shadow-(--shadow-float) min-[400px]:p-6 lg:order-1 lg:mt-0">
          <header className="flex flex-wrap items-center gap-3">
            <h1 className="text-[20px] leading-6 font-extrabold tracking-[-0.02em]">Request {r.id}</h1>
            <StatusBadge status={r.status} />
            {me.data?.data.role === 'viewer' && <ReadOnlyPill />}
          </header>
          <p className="mt-2 text-[24px] leading-tight font-extrabold tracking-tight break-words min-[400px]:text-[26px]">{r.customerName}</p>
          <dl className="mt-4 flex flex-col text-sm">
            {rows.map(([k, v]) => (
              <div key={k} className="flex items-baseline justify-between gap-6 border-b border-(--border) py-2 last:border-0">
                <dt className="text-xs text-(--muted)">{k}</dt>
                <dd className="min-w-0 text-right font-semibold break-words">{v}</dd>
              </div>
            ))}
          </dl>
          {(cancel.error || action.error) && <p role="alert" className="mt-3 text-sm text-(--danger-text)">{(cancel.error ?? action.error)?.message}</p>}
          <div className="mt-4 flex flex-col gap-2 text-[12.5px]">
            {r.priceEgp != null && <p className="rounded-[20px] bg-(--chip)/70 px-4 py-2">Price <strong>EGP {r.priceEgp}</strong> · {r.zone}{r.outOfZone ? ' (out-of-zone rate)' : ''}</p>}
            {r.etaLow != null && r.status === 'accepted' && <p className="rounded-[20px] bg-(--chip)/70 px-4 py-2">ETA <strong>{r.etaLow}–{r.etaHigh} min</strong></p>}
            {r.provider && <AssignmentExplanation requestId={r.id} fallback={r.dispatchReason} />}
            {r.batchId && <p className="rounded-[20px] bg-(--chip)/70 px-4 py-2">Batched trip {r.batchId} · stop {r.batchStop}</p>}
            {r.proofCode && r.status === 'completed' && <p className="rounded-[20px] bg-(--chip)/70 px-4 py-2">Proof of delivery code <strong>{r.proofCode}</strong></p>}
            <a href={`/track/${r.id}`} target="_blank" rel="noreferrer" className="flex min-h-11 items-center rounded-[20px] bg-(--chip)/70 px-4 py-2 font-semibold text-(--accent) hover:underline">Customer tracking link ↗</a>
          </div>
          {me.data?.data.role === 'admin' && r.status === 'pending' && (<>
            <button type="button" disabled={action.isPending}
              onClick={() => { action.reset(); action.mutate('assign-nearest') }}
              className="btn-primary mt-5 w-full rounded-full py-3 text-sm font-semibold text-white transition active:scale-[.98] disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--accent)">
              {action.isPending ? 'Assigning…' : 'Assign Best Provider'}
            </button>
            <button type="button" onClick={() => { cancel.reset(); if (!dialog.current?.open) dialog.current?.showModal() }}
              className="mt-2 w-full rounded-full bg-(--secondary) py-3 text-sm font-semibold transition hover:opacity-80 active:scale-[.98] focus-visible:outline-2 focus-visible:outline-(--accent)">
              Cancel Request
            </button>
          </>)}
          {me.data?.data.role === 'admin' && r.status === 'accepted' && (
            <button type="button" disabled={action.isPending}
              onClick={() => { action.reset(); action.mutate('reassign') }}
              className="mt-5 w-full rounded-full bg-(--secondary) py-3 text-sm font-semibold transition hover:opacity-80 active:scale-[.98] disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-(--accent)">
              {action.isPending ? 'Transferring…' : 'Reassign to best replacement'}
            </button>
          )}
          {me.data?.data.role === 'viewer' && (
            <p className="mt-5 rounded-[20px] bg-(--chip) px-4 py-3 text-sm text-(--muted)">
              You are signed in as a read-only viewer. Only an operations admin can assign, reassign or cancel a request.
            </p>
          )}
        </article>
        <div className="fade-in order-1 h-[300px] min-[400px]:h-[340px] sm:h-[400px] md:h-[440px] lg:order-2 lg:sticky lg:top-4 lg:h-[calc(100dvh-120px)]">
          <RealMap providers={providers.data?.data ?? []} selected={r} selectedProvider={null}
            onSelectProvider={() => {}} now={now} requests={[r]} detailsOpen />
        </div>
        </div>
        <dialog ref={dialog} aria-label="Confirm cancellation"
          className="m-auto w-[min(92vw,380px)] rounded-[28px] bg-(--card) p-6 text-(--text) shadow-2xl">
          <p className="font-semibold">Cancel {r.id}?</p>
          <p className="mt-1 text-sm text-(--muted)">This cannot be undone.</p>
          <div className="mt-5 flex gap-2">
            <button type="button" onClick={() => dialog.current?.close()}
              className="min-h-12 flex-1 rounded-full bg-(--secondary) py-2 text-sm font-semibold focus-visible:outline-2 focus-visible:outline-(--accent)">Keep request</button>
            <button type="button" disabled={cancel.isPending || r.status !== 'pending'} onClick={() => cancel.mutate()}
              className="min-h-12 flex-1 rounded-full bg-red-600 py-2 text-sm font-semibold text-white transition hover:bg-red-700 disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-red-600">
              {cancel.isPending ? 'Cancelling…' : 'Yes, cancel'}
            </button>
          </div>
        </dialog>
      </div>
    </div>
  )
}
