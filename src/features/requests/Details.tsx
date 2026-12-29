'use client'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import Link from 'next/link'
import { useRef } from 'react'
import { pickNewer } from '@/features/live/merge'
import { api, ApiError } from '@/lib/api'
import type { Role, ServiceRequest } from '@/shared/types'

export function Details({ id }: { id: string }) {
  const client = useQueryClient()
  const dialog = useRef<HTMLDialogElement>(null)
  const me = useQuery({ queryKey: ['me'], queryFn: () => api<{ data: { role: Role } }>('/api/auth/me') })
  const request = useQuery({ queryKey: ['requests', 'detail', id], queryFn: () => api<{ data: ServiceRequest }>(`/api/requests/${id}`),
    structuralSharing: (old, next) => {
      const a = old as { data: ServiceRequest } | undefined, b = next as { data: ServiceRequest }
      return { data: pickNewer(a?.data, b.data) }
    } })
  const cancel = useMutation({
    mutationFn: () => api(`/api/requests/${id}/cancel`, { method: 'POST' }),
    // refresh after failure too: a 409 means our copy is stale
    onSettled: async () => { await client.invalidateQueries({ queryKey: ['requests'] }); dialog.current?.close() },
  })
  if (request.isPending) return <p role="status">Loading…</p>
  if (!request.data) return (
    <p role="alert">
      {request.error instanceof ApiError && request.error.status === 404 ? 'Request not found.' : 'Could not load the request.'}{' '}
      <button className="underline" onClick={() => request.refetch()}>Retry</button> <Link className="underline" href="/">Back</Link>
    </p>
  )
  const r = request.data.data
  const when = (v: string | null) => (v ? new Date(v).toLocaleString('en-GB') : '—')
  const rows = {
    Customer: r.customerName, Status: r.status, Provider: r.provider?.name ?? '—',
    Pickup: `${r.pickup.lat.toFixed(4)}, ${r.pickup.lng.toFixed(4)}`,
    Destination: `${r.destination.lat.toFixed(4)}, ${r.destination.lng.toFixed(4)}`,
    Created: when(r.createdAt), Updated: when(r.updatedAt), Accepted: when(r.acceptedAt),
    Completed: when(r.completedAt), Cancelled: when(r.cancelledAt),
  }
  return (
    <div className="flex flex-col items-start gap-4">
      <Link className="underline" href="/">Back</Link>
      <h1 className="text-xl font-semibold">{r.id}</h1>
      <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-1">
        {Object.entries(rows).map(([k, v]) => <div key={k} className="contents"><dt className="font-medium">{k}</dt><dd>{v}</dd></div>)}
      </dl>
      {cancel.error && <p role="alert" className="text-red-600">{cancel.error.message}</p>}
      {me.data?.data.role === 'admin' && r.status === 'pending' && (
        <button className="rounded bg-red-600 p-2 text-white" onClick={() => { cancel.reset(); dialog.current?.showModal() }}>Cancel request</button>
      )}
      <dialog ref={dialog} aria-label="Confirm cancellation" className="m-auto rounded border p-4">
        <p>Cancel {r.id}? This cannot be undone.</p>
        <div className="mt-4 flex justify-end gap-3">
          <button onClick={() => dialog.current?.close()}>Keep request</button>
          <button className="rounded bg-red-600 p-2 text-white disabled:opacity-50" disabled={cancel.isPending || r.status !== 'pending'} onClick={() => cancel.mutate()}>
            {cancel.isPending ? 'Cancelling…' : 'Yes, cancel'}
          </button>
        </div>
      </dialog>
    </div>
  )
}
