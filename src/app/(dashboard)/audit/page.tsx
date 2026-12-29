'use client'
import { useQuery } from '@tanstack/react-query'
import { api } from '@/lib/api'
import type { AuditEntry } from '@/shared/types'
export default function AuditPage() {
  const q = useQuery({ queryKey: ['audit'], queryFn: () => api<{ data: AuditEntry[] }>('/api/audit'), refetchInterval: 8000 })
  return (
    <section className="p-4 lg:p-6" aria-label="Audit log">
      <h1 className="text-[28px] leading-8 font-extrabold tracking-[-0.02em]">Audit Log</h1>
      <p className="mt-1 text-sm text-(--muted)">Who did what, and when — assignments, cancellations, reassignments, and logins.</p>
      {q.isPending && <p role="status" className="mt-6 text-sm text-(--muted)">Loading…</p>}
      {q.data && q.data.data.length === 0 && <p className="mt-6 text-sm text-(--muted)">No actions recorded yet this session.</p>}
      <ul className="mt-5 flex max-w-3xl flex-col gap-2">
        {(q.data?.data ?? []).map((e) => (
          <li key={e.id} className="glass rounded-[20px] px-4 py-3 text-sm shadow-(--shadow-card)">
            <span className="font-bold capitalize">{e.action}</span> · {e.entityId}
            <span className="block text-(--muted)">{e.detail}</span>
            <span className="block text-xs text-(--muted)">{e.actor} · {new Date(e.at).toLocaleString('en-GB')}</span>
          </li>))}
      </ul>
    </section>
  )
}
