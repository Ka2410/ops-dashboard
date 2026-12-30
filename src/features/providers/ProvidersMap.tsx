'use client'
import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { mergeList } from '@/features/live/merge'
import { ProviderAvatar, ProviderBadge, ReadOnlyPill, coords, fmtDate, relativeTime, useNow } from '@/features/ui/shared'
import { api } from '@/lib/api'
import type { Provider, Role, ServiceRequest } from '@/shared/types'
import { RealMap } from './RealMap'
import { DailySummary } from '@/features/copilot/Copilot'

export function ProvidersMap() {
  const now = useNow(5000)
  const [selected, setSelected] = useState<Provider | null>(null)
  // Audit-log driver links land here as /map?provider=PRV-x.
  const [deepLinkId] = useState(() =>
    typeof location === 'undefined' ? null : new URLSearchParams(location.search).get('provider'))
  const [deepLinkCleared, setDeepLinkCleared] = useState(false)
  const [search, setSearch] = useState('')
  const me = useQuery({ queryKey: ['me'], queryFn: () => api<{ data: { role: Role } }>('/api/auth/me') })
  const q = useQuery({
    queryKey: ['providers'],
    queryFn: () => api<{ data: Provider[] }>('/api/providers'),
    structuralSharing: (old, next) => ({
      data: mergeList((old as { data: Provider[] } | undefined)?.data, (next as { data: Provider[] }).data),
    }),
  })
  const summary = useQuery({
    queryKey: ['requests', 'summary', null],
    queryFn: () => api<{ data: { pending: number; availableProviders: number; busyProviders: number } }>('/api/requests/summary'),
  })
  const requests = useQuery({
    queryKey: ['requests', 'providers-page'],
    queryFn: () => api<{ data: ServiceRequest[] }>('/api/requests?pageSize=50&sort=createdAt&order=desc'),
  })
  if (q.isPending) return (
    <div role="status" aria-label="Loading providers" className="flex flex-col gap-3 p-5">
      {[0, 1, 2].map((i) => (
        <div key={i} className="rounded-[20px] border border-(--border) bg-(--card) p-4">
          <div className="skeleton h-4 w-32 rounded-full" />
          <div className="skeleton mt-3 h-3.5 w-full rounded-full" />
          <div className="skeleton mt-3 h-3.5 w-2/3 rounded-full" />
        </div>
      ))}
    </div>
  )
  if (!q.data) return (
    <p role="alert" className="p-6 text-sm">Providers could not be loaded — the connection or session may have dropped. Your place is kept; retry to reload the list.{' '}
      <button className="font-semibold text-(--accent) hover:underline" onClick={() => q.refetch()}>Retry</button></p>
  )
  if (!q.data.data.length) return <p className="p-6 text-sm">No providers.</p>
  const providers = q.data.data.filter((p) => !search || `${p.name} ${p.id} ${p.status}`.toLowerCase().includes(search.toLowerCase()))
  const liveSelected = selected ? q.data.data.find((p) => p.id === selected.id) ?? selected
    : !deepLinkCleared && deepLinkId ? q.data.data.find((p) => p.id === deepLinkId) ?? null : null
  const stale = (p: Provider) => now - Date.parse(p.lastLocationAt) > 15_000
  const jobFor = (p: Provider) =>
    requests.data?.data.find((r) => r.status === 'accepted' && r.provider?.id === p.id)
    ?? (p.activeRequestId ? { id: p.activeRequestId } as ServiceRequest : undefined)
  return (
    <div className="relative flex h-[calc(100dvh-var(--safe-t)-60px-var(--tabbar-h)-var(--safe-b))] flex-col overflow-hidden md:h-dvh md:gap-3 md:overflow-hidden md:p-3 lg:h-dvh lg:min-h-[640px] lg:flex-row lg:gap-4 lg:p-4 lg:pl-1">
      <div className="fade-in relative order-1 min-h-0 flex-1 md:order-2 md:min-h-0 lg:order-1">
        <RealMap providers={providers} selected={null} selectedProvider={liveSelected}
          globalCounts={summary.data ? { available: summary.data.data.availableProviders, busy: summary.data.data.busyProviders, pending: summary.data.data.pending } : undefined}
          onSelectProvider={setSelected} now={now}
          requests={requests.data?.data ?? []}
          detailsOpen={!!liveSelected}
/>
      </div>
      <aside className="glass-panel sheet-in absolute inset-x-0 bottom-0 z-20 order-2 flex h-[68%] w-full shrink-0 flex-col overflow-hidden rounded-t-[28px] rounded-b-none shadow-(--shadow-float) md:relative md:inset-auto md:z-auto md:order-1 md:h-[46%] md:max-h-none md:shrink-0 md:rounded-[28px] lg:h-auto lg:order-2 lg:max-h-none lg:w-[320px] xl:w-[384px]" aria-label="Providers list">
        <div className="shrink-0 px-4 pt-2.5 pb-3 min-[400px]:px-5 md:pt-5"><div className="sheet-handle mb-2.5 md:hidden" aria-hidden />
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-[22px] leading-7 font-extrabold tracking-[-0.02em] md:text-[28px] md:leading-8">Providers</h1>
            {me.data?.data.role === 'viewer' && <ReadOnlyPill />}
          </div>
          <p className="mt-1 text-xs text-(--muted)">{search ? `${providers.length} of ${q.data.data.length} providers match search` : `${providers.length} provider${providers.length === 1 ? '' : 's'} · live positions in Cairo`}</p>
          <div className="mt-3 flex w-full items-center gap-2">
            <label className="relative min-w-0 flex-1">
              <span className="sr-only">Search providers</span>
              <input value={search} onChange={(e) => setSearch(e.target.value)} maxLength={100} placeholder="Search providers"
                className="h-11 w-full rounded-full border border-transparent bg-(--chip) px-4 text-sm outline-none placeholder:text-(--muted) focus:border-(--accent) focus:bg-(--card) focus:ring-2 focus:ring-(--accent)/45" />
            </label>
            <a href="/api/reports" download aria-label="Export performance report (CSV)" title="Export performance report (CSV)"
              className="flex min-h-11 shrink-0 items-center justify-center rounded-full bg-(--chip) px-4 text-xs font-bold whitespace-nowrap hover:opacity-80">Export CSV</a>
          </div>
        </div>
        {liveSelected && (
          <div className="mx-4 mb-3 flex shrink-0 items-center gap-3 rounded-[20px] bg-(--accent)/10 px-4 py-2.5">
            <span className="min-w-0 flex-1 truncate text-sm font-bold">{liveSelected.name}<span className="block truncate text-xs font-medium text-(--muted)">{liveSelected.phase} · updated {relativeTime(liveSelected.lastLocationAt, now)}</span></span>
            <button type="button" onClick={() => { setSelected(null); setDeepLinkCleared(true) }} aria-label="Clear selected provider" className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-(--card) font-bold md:h-8 md:w-8">×</button>
          </div>
        )}
        <DailySummary />
        {providers.length === 0 && (
          <p className="px-5 pb-5 text-sm text-(--muted)">No providers match “{search}”.</p>
        )}
        <div className="relative flex min-h-0 flex-1 flex-col"><ul className="scroll-visible nice-scroll flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-4 pt-1 pb-[calc(var(--tabbar-h)+var(--safe-b)+28px)] md:pb-5">
          {providers.map((p, i) => {
            const job = jobFor(p)
            return (
            <li key={p.id}>
              <button type="button" onClick={() => setSelected(p)} aria-pressed={liveSelected?.id === p.id}
                style={{ animationDelay: `${Math.min(i, 8) * 45}ms` }}
                className={`card-lift rise-in relative w-full overflow-hidden rounded-[20px] border bg-(--card) p-4 text-left shadow-(--shadow-card) hover:shadow-[0_14px_34px_rgba(16,24,40,.14)] focus-visible:outline-2 focus-visible:outline-(--accent) ${
                  liveSelected?.id === p.id ? 'border-(--accent)/50 shadow-[inset_0_0_0_1px_rgba(47,107,255,.35),0_14px_34px_rgba(47,107,255,.14)]' : 'border-(--border)'}`}>
                {liveSelected?.id === p.id && <span className="absolute inset-y-2 left-0 w-[5px] rounded-r-full bg-(--accent)" aria-hidden />}
                <span className="flex items-center gap-3">
                  <span className={stale(p) ? 'opacity-50 grayscale' : ''}>
                    <ProviderAvatar id={p.id} name={p.name} size={42} />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-semibold">{p.name}</span>
                    <span className="block text-xs text-(--muted)">{p.id} · {coords(p.location)}</span>
                  </span>
                  <ProviderBadge status={p.status} stale={stale(p)} phase={p.phase} />
                </span>
                <span className="mt-2 flex flex-wrap items-center gap-2">
                  <span className="rounded-full tone-completed px-2 py-0.5 text-xs font-bold">
{p.deliveriesToday ?? 0} deliveries today · ★ {(p.rating ?? 4.8).toFixed(1)}
                  </span>
                  {job
                    ? <span className="rounded-full tone-accepted px-2 py-0.5 text-xs font-bold">{p.phase === 'to-pickup' ? `To ${job.id} pickup` : `Delivering ${job.id}`}</span>
                    : <span className="rounded-full bg-(--chip) px-2 py-0.5 text-xs font-bold text-(--muted)">No shipment</span>}
                </span>
                <span className="mt-2 block text-xs text-(--muted)">
                  Updated {relativeTime(p.lastLocationAt, now)}{stale(p) && ' · stale location'} · click to fly to courier
                </span>
                <span className="sr-only">Last update {fmtDate(p.lastLocationAt)}</span>
              </button>
            </li>
            )
          })}
        </ul><div aria-hidden className="pointer-events-none absolute inset-x-0 bottom-0 h-10 bg-gradient-to-t from-(--panel) to-transparent md:hidden" /></div>
      </aside>
    </div>
  )
}
