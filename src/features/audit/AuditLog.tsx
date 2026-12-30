'use client'
import { useMemo, useState } from 'react'
import Link from 'next/link'
import { useQuery } from '@tanstack/react-query'
import {
  AlertTriangle, ArrowLeftRight, ArrowRight, ChevronDown, Clock, Download, Layers,
  Pause, Play, PlusCircle, Search, Truck, UserCheck, XCircle, History,
} from 'lucide-react'
import { api, ApiError } from '@/lib/api'
import type { AuditEntry } from '@/shared/types'
import { ProviderAvatar, relativeTime, useNow } from '@/features/ui/shared'
import {
  AUDIT_TYPES, EMPTY_FILTERS, auditCsv, auditRequestId, auditSummary,
  filterAudit, groupByHour, type AuditFilters, type AuditTypeFilter,
} from './auditLogic'

const TYPE_META: Record<string, { label: string; icon: typeof UserCheck; color: string; bg: string }> = {
  assign: { label: 'Assign', icon: UserCheck, color: 'var(--accepted-text)', bg: 'var(--accepted-bg)' },
  cancel: { label: 'Cancel', icon: XCircle, color: 'var(--cancelled-text)', bg: 'var(--cancelled-bg)' },
  reassign: { label: 'Reassign', icon: ArrowLeftRight, color: '#8b5cf6', bg: 'rgba(139,92,246,.14)' },
  stale: { label: 'Stale alert', icon: AlertTriangle, color: 'var(--pending-text)', bg: 'var(--pending-bg)' },
  create: { label: 'Create', icon: PlusCircle, color: 'var(--completed-text)', bg: 'var(--completed-bg)' },
  batch: { label: 'Batch', icon: Layers, color: '#0d9488', bg: 'rgba(13,148,136,.14)' },
}
const metaFor = (action: string) => TYPE_META[action] ?? { label: action, icon: History, color: '#64748b', bg: 'rgba(100,116,139,.14)' }
const PAGE = 25
const eventKey = (e: AuditEntry) => `${e.id}|${e.at}|${e.entityId}`

export function AuditLog() {
  const now = useNow(15000)
  const [filters, setFilters] = useState<AuditFilters>(EMPTY_FILTERS)
  const [visible, setVisible] = useState(PAGE)
  const [expanded, setExpanded] = useState<Set<string>>(new Set())
  const [paused, setPaused] = useState(false)
  const [frozen, setFrozen] = useState<AuditEntry[] | null>(null)

  const q = useQuery({
    queryKey: ['audit'],
    queryFn: () => api<{ data: AuditEntry[] }>('/api/audit'),
    refetchInterval: 5000,
  })

  const live = useMemo(() => q.data?.data ?? [], [q.data])
  const entries = paused && frozen ? frozen : live
  const newCount = useMemo(() => {
    if (!paused || !frozen) return 0
    const seen = new Set(frozen.map(eventKey))
    return live.filter((e) => !seen.has(eventKey(e))).length
  }, [paused, frozen, live])

  const summary = useMemo(() => auditSummary(entries), [entries])
  const filtered = useMemo(() => filterAudit(entries, filters, now), [entries, filters, now])
  const groups = useMemo(() => groupByHour(filtered.slice(0, visible)), [filtered, visible])
  const actors = useMemo(() => [...new Set(entries.map((e) => e.actor))], [entries])
  const drivers = useMemo(() => [...new Set(entries.flatMap((e) =>
    [e.meta?.providerName, e.meta?.fromProviderName].filter(Boolean) as string[]))].sort(), [entries])
  const typeCounts = useMemo(() => {
    const m = new Map<string, number>()
    for (const e of entries) m.set(e.action, (m.get(e.action) ?? 0) + 1)
    return m
  }, [entries])

  const set = (patch: Partial<AuditFilters>) => { setFilters((f) => ({ ...f, ...patch })); setVisible(PAGE) }
  const togglePause = () => {
    if (paused) { setPaused(false); setFrozen(null) }
    else { setFrozen(live); setPaused(true) }
  }
  const exportCsv = () => {
    const blob = new Blob([auditCsv(filtered)], { type: 'text/csv;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url; a.download = 'audit-log.csv'; a.click()
    URL.revokeObjectURL(url)
  }
  const toggleExpanded = (key: string) => setExpanded((s) => {
    const next = new Set(s)
    if (next.has(key)) next.delete(key); else next.add(key)
    return next
  })

  const stats = [
    { label: 'Events', value: q.isPending ? '…' : summary.total },
    { label: 'Assigns', value: q.isPending ? '…' : summary.assigns },
    { label: 'Cancels', value: q.isPending ? '…' : summary.cancels },
    { label: 'Reassigns', value: q.isPending ? '…' : summary.reassigns },
    { label: 'Stale alerts', value: q.isPending ? '…' : summary.stale },
    { label: 'Last event', value: q.isPending ? '…' : summary.lastAt ? relativeTime(summary.lastAt, now) : '—' },
  ]

  return (
    <section className="mx-auto w-full max-w-4xl px-4 py-4 pb-[calc(var(--tabbar-h)+var(--safe-b)+28px)] md:p-6" aria-label="Audit log">
      <div className="flex flex-wrap items-start gap-3">
        <div className="min-w-0 flex-1">
          <h1 className="text-[24px] leading-7 font-extrabold tracking-[-0.02em] min-[400px]:text-[28px] min-[400px]:leading-8">Audit Log</h1>
          <p className="mt-1 text-sm text-(--muted)">Investigation center — every real operational event in this world window, with who, why, and before → after.</p>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <button type="button" onClick={togglePause} aria-pressed={paused}
            className={`flex min-h-11 items-center gap-2 rounded-full px-4 text-xs font-bold shadow-(--shadow-card) ${paused ? 'tone-pending' : 'bg-(--card) text-(--text)'}`}>
            {paused ? <Play size={14} aria-hidden /> : <Pause size={14} aria-hidden />}
            {paused ? 'Resume live' : 'Pause live'}
            {!paused && <span className="live-dot h-2 w-2 rounded-full bg-emerald-500" aria-hidden />}
          </button>
          <button type="button" onClick={exportCsv} disabled={!filtered.length}
            className="flex min-h-11 items-center gap-2 rounded-full bg-(--card) px-4 text-xs font-bold shadow-(--shadow-card) disabled:opacity-40">
            <Download size={14} aria-hidden /> Export CSV
          </button>
        </div>
      </div>

      {paused && newCount > 0 && (
        <button type="button" onClick={togglePause}
          className="pop-in mt-4 flex w-full items-center justify-center gap-2 rounded-full bg-accent-solid px-4 py-3 text-sm font-bold text-white shadow-(--shadow-float)">
          {newCount} new event{newCount === 1 ? '' : 's'} arrived while paused — show them
        </button>
      )}
      {paused && newCount === 0 && (
        <p className="mt-4 rounded-full tone-pending px-4 py-2.5 text-center text-xs font-bold" role="status">
          Paused — reading a frozen snapshot, new events will not shift this list.
        </p>
      )}

      {/* summary strip */}
      <div className="mt-5 grid grid-cols-3 gap-2.5 sm:grid-cols-6" aria-label="Audit summary">
        {stats.map((s) => (
          <div key={s.label} className="glass rounded-[20px] px-3.5 py-3 shadow-(--shadow-card)">
            <span className="stat-value block truncate">{s.value}</span>
            <span className="mt-1 block text-xs font-semibold text-(--muted)">{s.label}</span>
          </div>
        ))}
      </div>

      {/* filters */}
      <div className="glass mt-4 rounded-[28px] p-4 shadow-(--shadow-card)">
        <label className="relative block">
          <span className="sr-only">Search audit events</span>
          <Search size={16} aria-hidden className="pointer-events-none absolute top-1/2 left-4 -translate-y-1/2 text-(--muted)" />
          <input value={filters.q} onChange={(e) => set({ q: e.target.value })} maxLength={100}
            placeholder="Search request, customer, driver, actor…"
            className="h-11 w-full rounded-full border border-transparent bg-(--chip) pr-4 pl-11 text-sm outline-none placeholder:text-(--muted) focus:border-(--accent) focus:bg-(--card) focus:ring-2 focus:ring-(--accent)/45" />
        </label>
        <div className="scroll-fade-x no-scrollbar mt-3 flex gap-2 overflow-x-auto pb-0.5" role="group" aria-label="Event type">
          {AUDIT_TYPES.map((t) => {
            const active = filters.type === t
            const count = t === 'all' ? entries.length : typeCounts.get(t) ?? 0
            return (
              <button key={t} type="button" aria-pressed={active}
                onClick={() => set({ type: t as AuditTypeFilter })}
                className={`flex min-h-11 shrink-0 items-center gap-1.5 rounded-full px-3.5 text-xs font-bold whitespace-nowrap ${active ? 'bg-accent-solid text-white' : 'bg-(--chip) text-(--muted) hover:text-(--text)'}`}>
                {t === 'all' ? 'All' : metaFor(t).label}
                <span className={`rounded-full px-1.5 py-0.5 text-xs ${active ? 'bg-white/25' : 'bg-(--card)'}`}>{count}</span>
              </button>
            )
          })}
        </div>
        <div className="mt-3 grid grid-cols-1 gap-2.5 min-[480px]:grid-cols-3">
          <label className="block">
            <span className="mb-1 block text-xs font-bold text-(--muted)">Actor</span>
            <select value={filters.actor} onChange={(e) => set({ actor: e.target.value })} aria-label="Filter by actor"
              className="h-11 w-full rounded-full border border-transparent bg-(--chip) px-4 text-sm font-semibold outline-none focus:border-(--accent)">
              <option value="all">All actors</option>
              {actors.map((a) => <option key={a} value={a}>{a === 'system' ? 'System (auto)' : a}</option>)}
            </select>
          </label>
          <label className="block">
            <span className="mb-1 block text-xs font-bold text-(--muted)">Driver</span>
            <select value={filters.driver} onChange={(e) => set({ driver: e.target.value })} aria-label="Filter by driver"
              className="h-11 w-full rounded-full border border-transparent bg-(--chip) px-4 text-sm font-semibold outline-none focus:border-(--accent)">
              <option value="all">All drivers</option>
              {drivers.map((d) => <option key={d} value={d}>{d}</option>)}
            </select>
          </label>
          <label className="block">
            <span className="mb-1 block text-xs font-bold text-(--muted)">Time</span>
            <select value={filters.windowMinutes} onChange={(e) => set({ windowMinutes: Number(e.target.value) })} aria-label="Filter by time"
              className="h-11 w-full rounded-full border border-transparent bg-(--chip) px-4 text-sm font-semibold outline-none focus:border-(--accent)">
              <option value={0}>Whole window</option>
              <option value={15}>Last 15 minutes</option>
              <option value={60}>Last hour</option>
              <option value={180}>Last 3 hours</option>
            </select>
          </label>
        </div>
      </div>

      {q.isPending && (
        <div role="status" aria-label="Loading audit events" className="mt-6 flex flex-col gap-2.5">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="rounded-[20px] border border-(--border) bg-(--card) px-4 py-3.5">
              <div className="skeleton h-4 w-40 rounded-full" />
              <div className="skeleton mt-3 h-3.5 w-full rounded-full" />
              <div className="skeleton mt-2 h-3.5 w-1/2 rounded-full" />
            </div>
          ))}
        </div>
      )}
      {q.isError && (
        <p role="alert" className="mt-6 rounded-[20px] bg-(--card) p-4 text-sm">
          {q.error instanceof ApiError && q.error.status === 403
            ? 'The audit log is admin-only. Your read-only viewer account cannot open it.'
            : 'Audit events could not be loaded — the connection or session may have dropped. Retry to reload the log.'}{' '}
          {!(q.error instanceof ApiError && q.error.status === 403) && (
            <button className="inline-flex min-h-11 items-center px-2 font-semibold text-(--accent) hover:underline" onClick={() => q.refetch()}>Retry</button>
          )}
        </p>
      )}
      {q.data && entries.length === 0 && <p className="mt-6 text-sm text-(--muted)">No actions recorded yet this session.</p>}
      {q.data && entries.length > 0 && filtered.length === 0 && (
        <div className="glass mt-6 rounded-[28px] p-6 text-center shadow-(--shadow-card)">
          <p className="text-sm font-semibold">No events match these filters.</p>
          <button type="button" onClick={() => { setFilters(EMPTY_FILTERS); setVisible(PAGE) }}
            className="mt-3 min-h-11 rounded-full bg-(--chip) px-5 text-xs font-bold">Clear filters</button>
        </div>
      )}

      {filtered.length > 0 && (
        <p className="mt-5 text-xs font-semibold text-(--muted)" role="status">
          Showing {Math.min(visible, filtered.length)} of {filtered.length} matching events
          {filtered.length !== entries.length ? ` · ${entries.length} in window` : ''}
        </p>
      )}

      {/* timeline grouped by hour */}
      <div className="mt-3">
        {groups.map((g) => (
          <div key={g.key} className="relative">
            <h2 className="sticky top-2 z-10 mt-5 mb-3 inline-flex items-center gap-2 rounded-full bg-(--float-solid) px-4 py-2 text-xs font-extrabold text-(--float-text) shadow-(--shadow-float) first:mt-2">
              <Clock size={13} aria-hidden /> {g.label}
              <span className="rounded-full bg-white/20 px-1.5 py-0.5 text-xs">{g.entries.length}</span>
            </h2>
            <ul className="relative ml-5 flex flex-col gap-2.5 border-l-2 border-(--border) pl-5 sm:ml-6 sm:pl-6">
              {g.entries.map((e) => {
                const m = metaFor(e.action)
                const Icon = m.icon
                const key = eventKey(e)
                const open = expanded.has(key)
                const reqId = auditRequestId(e)
                return (
                  <li key={key} className="relative">
                    <span aria-hidden className="absolute top-4 -left-[37px] flex h-8 w-8 items-center justify-center rounded-full border-2 border-(--bg) shadow-(--shadow-card) sm:-left-[41px]"
                      style={{ background: m.bg, color: m.color }}>
                      <Icon size={15} />
                    </span>
                    <article className="glass card-lift min-w-0 rounded-[20px] px-4 py-3.5 shadow-(--shadow-card)">
                      <div className="flex items-start gap-3">
                        <div className="min-w-0 flex-1">
                          <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
                            <span className="font-extrabold" style={{ color: m.color }}>{m.label}</span>
                            {reqId
                              ? <Link href={`/requests/${reqId}`} className="font-bold text-(--accent) hover:underline">{e.entityId}</Link>
                              : <span className="font-bold">{e.entityId}</span>}
                            {e.meta?.customerName && <span className="text-(--muted)">· {e.meta.customerName}</span>}
                          </p>
                          <p className="mt-0.5 text-sm break-words text-(--muted)">{e.detail}</p>
                          <p className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-(--muted)">
                            <span className="rounded-full bg-(--chip) px-2 py-0.5 font-bold">{e.actor === 'system' ? 'System' : e.actor}</span>
                            {e.meta?.providerName && e.meta.providerId && (
                              <span className="inline-flex items-center gap-1.5 font-semibold">
                                <ProviderAvatar id={e.meta.providerId} name={e.meta.providerName} size={18} /> {e.meta.providerName}
                              </span>
                            )}
                            <time dateTime={e.at}>
                              {new Date(e.at).toLocaleTimeString('en-GB')} · {relativeTime(e.at, now)}
                            </time>
                          </p>
                        </div>
                        <button type="button" onClick={() => toggleExpanded(key)} aria-expanded={open}
                          aria-label={`${open ? 'Hide' : 'Show'} details for ${m.label} ${e.entityId}`}
                          className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-(--chip) text-(--muted) hover:text-(--text)">
                          <ChevronDown size={17} aria-hidden className={`transition-transform duration-300 ${open ? 'rotate-180' : ''}`} />
                        </button>
                      </div>

                      {open && (
                        <div className="pop-in mt-3 border-t border-(--border) pt-3">
                          {(e.meta?.before || e.meta?.after) && (
                            <p className="flex flex-wrap items-center gap-2 text-xs font-bold">
                              <span className="rounded-full bg-(--chip) px-3 py-1.5 capitalize">{e.meta.before ?? '—'}</span>
                              <ArrowRight size={14} aria-hidden className="text-(--muted)" />
                              <span className="rounded-full px-3 py-1.5 capitalize" style={{ background: m.bg, color: m.color }}>{e.meta.after ?? '—'}</span>
                            </p>
                          )}
                          {e.meta?.reason && (
                            <p className="mt-2.5 text-sm text-(--muted)">
                              <span className="font-bold text-(--text)">Why: </span>{e.meta.reason}
                              {e.meta.score !== undefined && <span className="ml-2 rounded-full bg-(--chip) px-2 py-0.5 text-xs font-extrabold text-(--text)">score {e.meta.score}</span>}
                            </p>
                          )}
                          {!e.meta?.before && !e.meta?.reason && (
                            <p className="text-sm text-(--muted)">Recorded {new Date(e.at).toLocaleString('en-GB')} by {e.actor}.</p>
                          )}
                          <div className="mt-3 flex flex-wrap gap-2">
                            {reqId && (
                              <Link href={`/requests/${reqId}`}
                                className="flex min-h-11 items-center rounded-full bg-(--accent)/10 px-4 text-xs font-extrabold text-(--accent) hover:bg-(--accent)/20">
                                Request details
                              </Link>
                            )}
                            {e.meta?.providerId && (
                              <Link href={`/map?provider=${e.meta.providerId}`}
                                className="flex min-h-11 items-center gap-1.5 rounded-full bg-(--chip) px-4 text-xs font-extrabold hover:opacity-80">
                                <Truck size={13} aria-hidden /> Driver on map
                              </Link>
                            )}
                            {reqId && (
                              <a href={`/track/${reqId}`} target="_blank" rel="noreferrer"
                                className="flex min-h-11 items-center rounded-full bg-(--chip) px-4 text-xs font-extrabold hover:opacity-80">
                                Customer tracking
                              </a>
                            )}
                          </div>
                        </div>
                      )}
                    </article>
                  </li>
                )
              })}
            </ul>
          </div>
        ))}
      </div>

      {visible < filtered.length && (
        <button type="button" onClick={() => setVisible((v) => v + PAGE)}
          className="mt-6 flex min-h-12 w-full items-center justify-center rounded-full bg-(--card) text-sm font-extrabold shadow-(--shadow-card) hover:opacity-85">
          Load more · {filtered.length - visible} remaining
        </button>
      )}
    </section>
  )
}
