'use client'
import { useQuery } from '@tanstack/react-query'
import { api, ApiError } from '@/lib/api'
import type { AuditEntry } from '@/shared/types'
export default function AuditPage() {
  const q = useQuery({ queryKey: ['audit'], queryFn: () => api<{ data: AuditEntry[] }>('/api/audit'), refetchInterval: 8000 })
  return (
    <section className="mx-auto w-full max-w-3xl px-4 py-4 pb-[calc(var(--tabbar-h)+var(--safe-b)+28px)] md:p-6" aria-label="Audit log">
      <h1 className="text-[24px] leading-7 font-extrabold min-[400px]:text-[28px] min-[400px]:leading-8 tracking-[-0.02em]">Audit Log</h1>
      <p className="mt-1 text-sm text-(--muted)">Real operational events only — assignments, cancellations, reassignments and creations, in this world window.</p>
      {q.isPending && <p role="status" className="mt-6 text-sm text-(--muted)">Loading…</p>}
      {q.isError && (
        <p role="alert" className="mt-6 rounded-[20px] bg-(--card) p-4 text-sm">
          {q.error instanceof ApiError && q.error.status === 403
            ? 'The audit log is admin-only. Your read-only viewer account cannot open it.'
            : 'Could not load the audit log.'}{' '}
          {!(q.error instanceof ApiError && q.error.status === 403) && (
            <button className="inline-flex min-h-11 items-center px-2 font-semibold text-(--accent) hover:underline" onClick={() => q.refetch()}>Retry</button>
          )}
        </p>
      )}
      {q.data && q.data.data.length === 0 && <p className="mt-6 text-sm text-(--muted)">No actions recorded yet this session.</p>}
      <ul className="mt-5 flex flex-col gap-2.5">
        {(q.data?.data ?? []).map((e) => (
          <li key={e.id} className="glass min-w-0 rounded-[20px] px-4 py-3.5 text-sm break-words shadow-(--shadow-card)">
            <span className="font-bold capitalize">{e.action}</span> · {e.entityId}
            <span className="block break-words text-(--muted)">{e.detail}</span>
            <span className="mt-1 block text-xs break-all text-(--muted)">{e.actor} · {new Date(e.at).toLocaleString('en-GB')}</span>
          </li>))}
      </ul>
    </section>
  )
}
