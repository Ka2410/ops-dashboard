'use client'
import { flexRender, useTable } from '@tanstack/react-table'
import { ChevronLeft, ChevronRight, Download, Keyboard, Search, TriangleAlert, X } from 'lucide-react'
import { useRouter } from 'next/navigation'
import { useEffect, useRef, type RefObject } from 'react'
import { CountUp, ReadOnlyPill, StatusBadge, fmtDate } from '@/features/ui/shared'
import { type RequestStatus, STATUSES } from '@/shared/types'
import { NO_REQUESTS, requestColumns, setParams, tableFeaturesConfig, type RequestList } from './shared'

type Counts = Record<RequestStatus, number> & { slaBreaches: number; deliveriesToday: number; avgWaitingMinutes: number; slaCompliancePct: number }
type Props = {
  list: { data?: RequestList; isError: boolean; isPending: boolean }
  counts: { data?: { data: Counts }; isError: boolean }
  isViewer: boolean; query: string; statusFilter: string
  page: number; totalPages?: number
  sorting: { id: string; desc: boolean }[]
  tableSearchRef: RefObject<HTMLInputElement | null>
  timerRef: RefObject<ReturnType<typeof setTimeout> | undefined>
  helpDialog: RefObject<HTMLDialogElement | null>
  clearFilters: () => void; retry: () => void; exportCsv: () => void
}

export function RequestsTableView({ list, counts, isViewer, query, statusFilter, page, totalPages, sorting, tableSearchRef, timerRef, helpDialog, clearFilters, retry, exportCsv }: Props) {
  const router = useRouter()
  const scrollY = useRef<number | null>(null)
  useEffect(() => { // keep the reader's place when paging
    if (scrollY.current !== null) { window.scrollTo(0, scrollY.current); scrollY.current = null }
  }, [page, list.data])
  const goPage = (next: number) => { scrollY.current = window.scrollY; setParams({ page: String(next) }) }
  const pager = (label: string) => (
    <nav className="flex items-center justify-between gap-2 rounded-full border border-(--border) bg-(--card) p-1.5 shadow-(--shadow-float) md:justify-start md:gap-3" aria-label={label}>
      <button type="button" disabled={page <= 1} onClick={() => goPage(page - 1)}
        className="inline-flex min-h-11 items-center gap-1 rounded-full bg-(--secondary) px-4 py-2 text-sm font-semibold transition enabled:hover:opacity-80 disabled:opacity-40 focus-visible:outline-2 focus-visible:outline-(--accent) md:min-h-9">
        <ChevronLeft size={16} aria-hidden /> Previous
      </button>
      <span className="text-sm whitespace-nowrap text-(--muted)" aria-live="polite">Page {page} of {totalPages ?? '…'}</span>
      <button type="button" disabled={!totalPages || page >= totalPages} onClick={() => goPage(page + 1)}
        className="inline-flex min-h-11 items-center gap-1 rounded-full bg-(--secondary) px-4 py-2 text-sm font-semibold transition enabled:hover:opacity-80 disabled:opacity-40 focus-visible:outline-2 focus-visible:outline-(--accent) md:min-h-9">
        Next <ChevronRight size={16} aria-hidden />
      </button>
    </nav>
  )
  const table = useTable({
    features: tableFeaturesConfig, columns: requestColumns, data: list.data?.data ?? NO_REQUESTS, rowCount: list.data?.meta.total,
    manualSorting: true, manualPagination: true, enableSortingRemoval: false,
    state: { sorting, pagination: { pageIndex: page - 1, pageSize: 10 } },
    onSortingChange: (u) => {
      const [s] = typeof u === 'function' ? u(sorting) : u
      if (s) setParams({ sort: s.id, order: s.desc ? 'desc' : 'asc' })
    },
  })
  return (
    <section id="table" className="px-3 py-3 pb-[calc(var(--tabbar-h)+var(--safe-b)+24px)] md:pb-4 lg:px-4 lg:pl-1 lg:pb-6" aria-label="All requests">
      <div className="glass-panel pop-in mx-auto w-full max-w-7xl rounded-[28px] px-4 py-5 sm:px-6 sm:py-6">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="text-[24px] leading-7 font-extrabold tracking-[-0.02em] sm:text-[20px] sm:leading-6">All Requests</h2>{isViewer && <ReadOnlyPill />}
          <span className="ml-auto flex gap-2">
            <button type="button" onClick={exportCsv} className="inline-flex min-h-11 items-center gap-2 rounded-full bg-(--secondary) px-4 py-2 text-[13px] font-semibold md:min-h-9 transition hover:opacity-80 active:scale-95 focus-visible:outline-2 focus-visible:outline-(--accent)">
              <Download size={14} aria-hidden /> Export CSV
            </button>
            <button type="button" aria-label="Keyboard shortcuts" onClick={() => { if (!helpDialog.current?.open) helpDialog.current?.showModal() }} className="hidden h-11 w-11 items-center justify-center rounded-full bg-(--secondary) md:inline-flex md:h-9 md:w-9 transition hover:opacity-80 active:scale-95 focus-visible:outline-2 focus-visible:outline-(--accent)">
              <Keyboard size={16} aria-hidden />
            </button>
          </span>
        </div>
        <div className="mt-4 flex flex-col gap-3 sm:mt-5 sm:flex-row sm:flex-wrap sm:items-center sm:gap-2">
          <label className="relative w-full min-w-0 flex-1 sm:min-w-[200px]">
            <Search size={16} className="pointer-events-none absolute top-1/2 left-3.5 -translate-y-1/2 text-(--muted)" aria-hidden />
            <input ref={tableSearchRef} aria-label="Search all requests" placeholder="Search ID, customer, status…" defaultValue={query} maxLength={100}
              className="h-11 w-full rounded-full border border-transparent bg-(--chip) pr-9 pl-10 text-sm outline-none placeholder:text-(--muted) focus:border-(--accent)/50 focus:bg-(--card) focus:ring-2 focus:ring-(--accent)/20"
              onChange={(e) => { const q = e.target.value; clearTimeout(timerRef.current); timerRef.current = setTimeout(() => setParams({ q }), 300) }} />
            {query && (<button type="button" aria-label="Clear search" onClick={() => { if (tableSearchRef.current) tableSearchRef.current.value = ''; setParams({ q: '' }) }}
              className="absolute top-1/2 right-2 flex h-6 w-6 -translate-y-1/2 items-center justify-center rounded-full text-(--muted) transition hover:bg-(--border) hover:text-(--text) focus-visible:outline-2 focus-visible:outline-(--accent)"><X size={14} /></button>)}
          </label>
          <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Filter by status">
            {STATUSES.map((s) => {
              const active = statusFilter === s
              return (
                <button key={s} type="button" aria-pressed={active} onClick={() => setParams({ status: active ? '' : s })}
                  className={`inline-flex min-h-11 shrink-0 items-center gap-2 rounded-full border px-4 md:min-h-9 text-xs font-medium capitalize transition focus-visible:outline-2 focus-visible:outline-(--accent) ${active ? 'border-(--accent) bg-(--accent)/10 text-(--accent)' : 'border-(--border) bg-(--card) text-(--muted) hover:text-(--text)'}`}>
                  {s}{active && <X size={12} aria-hidden />}
                </button>
              )
            })}
            {(statusFilter || query) && <button type="button" onClick={clearFilters} className="ml-1 text-xs font-semibold text-(--accent) hover:underline">Clear All</button>}
          </div>
        </div>
        <p className="mt-5 text-xs font-semibold text-(--muted)" aria-live="polite">
          {(query || statusFilter)
            ? <>Showing <strong className="text-(--text)">{list.data?.meta.total ?? '…'}</strong> matching requests. Cards below are global totals for all requests, not the filtered result.</>
            : <>Cards below are global totals for all <strong className="text-(--text)">{list.data?.meta.total ?? '…'}</strong> requests.</>}
        </p>
        <div className="mt-3 grid grid-cols-2 gap-3 min-[520px]:grid-cols-3" aria-label="Global key performance indicators (all requests)">
          {[
            { label: 'Deliveries today', value: counts.data?.data.deliveriesToday, suffix: '' },
            { label: 'Avg waiting (pending)', value: counts.data?.data.avgWaitingMinutes, suffix: ' min' },
            { label: 'SLA compliance', value: counts.data?.data.slaCompliancePct, suffix: '%' },
          ].map(k => (
            <div key={k.label} className="min-w-0 rounded-[20px] border border-(--border) bg-(--card) p-4 shadow-(--shadow-card) max-[519px]:last:col-span-2">
              <span className="block text-[11px] font-semibold tracking-wide text-(--muted) uppercase">{k.label}</span>
              <span className="mt-2 block text-[28px] leading-none font-extrabold tracking-tight"><CountUp value={k.value} />{k.suffix}</span>
              {k.suffix === '%' && (
                <span className="sla-track mt-3 block" role="progressbar" aria-label="SLA compliance" aria-valuemin={0} aria-valuemax={100} aria-valuenow={k.value ?? 0}>
                  <span className={`sla-fill block ${(k.value ?? 100) < 70 ? 'bad' : (k.value ?? 100) < 90 ? 'warn' : ''}`} style={{ width: `${k.value ?? 0}%` }} />
                </span>
              )}
            </div>
          ))}
        </div>
        <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
          {STATUSES.map((s) => (
            <button key={s} type="button" onClick={() => setParams({ status: statusFilter === s ? '' : s })}
              aria-pressed={statusFilter === s}
              className={`min-w-0 rounded-[20px] border bg-(--card) p-4 text-left shadow-(--shadow-card) transition hover:-translate-y-px focus-visible:outline-2 focus-visible:outline-(--accent) ${
                statusFilter === s ? 'border-(--accent)/60' : 'border-(--border)'}`}>
              <StatusBadge status={s} />
              <span className="mt-2 block text-[28px] leading-none font-extrabold tracking-[-0.02em] tabular-nums"><CountUp value={counts.data?.data[s]} /></span>
            </button>
          ))}
          <button type="button" onClick={() => setParams({ status: 'pending' })} aria-pressed={statusFilter === 'pending'}
            className="min-w-0 rounded-[20px] border border-red-500/30 bg-(--card) p-4 text-left shadow-(--shadow-card) transition hover:-translate-y-px focus-visible:outline-2 focus-visible:outline-(--accent)">
            <span className="inline-flex items-center gap-2 rounded-full bg-red-500/12 px-3 py-1 text-xs font-bold text-red-600"><TriangleAlert size={12} aria-hidden /> SLA breaches</span>
            <span className="mt-2 block text-[28px] leading-none font-extrabold tracking-[-0.02em] tabular-nums"><CountUp value={counts.data?.data.slaBreaches} /></span>
            <span className="mt-1 block text-[11px] text-(--muted)">pending over 30 min</span>
            <span className="sla-track mt-3 block" aria-hidden>
              <span className="sla-fill bad block" style={{ width: `${counts.data ? Math.min(100, (counts.data.data.slaBreaches / Math.max(1, counts.data.data.pending)) * 100) : 0}%` }} />
            </span>
          </button>
        </div>

        {(list.isError || counts.isError) && (
          <p role="alert" className="mt-4 rounded-[20px] bg-(--card) p-4 text-sm">Could not load data.{' '}
            <button className="font-semibold text-(--accent) hover:underline" onClick={retry}>Retry</button></p>
        )}
        {list.isPending && <p role="status" className="mt-4 text-sm text-(--muted)">Loading…</p>}
        {list.data?.data.length === 0 && (
          <div className="mt-4 rounded-[20px] bg-(--card) p-8 text-center">
            <p className="font-medium">No matching requests.</p>
            <button type="button" onClick={clearFilters} className="mt-2 inline-flex min-h-11 items-center px-3 text-sm font-semibold text-(--accent) hover:underline">Clear filters</button>
          </div>
        )}
        <div className="mt-4">{pager('Pagination top')}</div>
        <ul className="mt-4 flex flex-col gap-3 md:hidden" aria-label="Requests">
          {(list.data?.data ?? []).map((r) => (
            <li key={r.id}>
              <button type="button" onClick={() => { try { sessionStorage.setItem('ops-selected', JSON.stringify(r)) } catch {} router.push(`/?selected=${encodeURIComponent(r.id)}`) }}
                className="card-lift w-full rounded-[20px] border border-(--border) bg-(--card) p-4 text-left shadow-(--shadow-card) active:scale-[.99]">
                <span className="flex items-start justify-between gap-3">
                  <span className="min-w-0 font-extrabold tracking-tight break-words">{r.customerName}</span><StatusBadge status={r.status} />
                </span>
                <span className="mt-1.5 block text-[13px] text-(--muted)">{r.id} · {r.provider?.name ?? 'Not assigned'}</span>
                <span className="mt-0.5 flex flex-wrap gap-x-2 text-[12px] leading-relaxed text-(--muted)"><span>Created {fmtDate(r.createdAt)}</span><span aria-hidden>·</span><span>Updated {fmtDate(r.updatedAt)}</span></span>
              </button>
            </li>
          ))}
        </ul>
        <div className="nice-scroll mt-4 hidden overflow-x-auto rounded-[20px] border border-(--border) bg-(--card) shadow-(--shadow-card) md:block">
          <table className="w-full min-w-[640px] text-left text-sm">
            <thead>
              {table.getHeaderGroups().map((g) => (
                <tr key={g.id} className="border-b border-(--border) text-xs tracking-wide text-(--muted) uppercase">
                  {g.headers.map((h) => {
                    const dir = h.column.getIsSorted()
                    const label = flexRender(h.column.columnDef.header, h.getContext())
                    return (
                      <th key={h.id} className="px-4 py-3 font-semibold"
                        aria-sort={dir ? (dir === 'asc' ? 'ascending' : 'descending') : undefined}>
                        {h.column.getCanSort()
                          ? <button type="button" className="inline-flex items-center gap-1 hover:text-(--text) focus-visible:outline-2 focus-visible:outline-(--accent)"
                              onClick={h.column.getToggleSortingHandler()}>{label} {dir === 'asc' ? '↑' : dir === 'desc' ? '↓' : '↕'}</button>
                          : label}
                      </th>
                    )
                  })}
                </tr>
              ))}
            </thead>
            <tbody>
              {table.getRowModel().rows.map((row) => (
                <tr key={row.id} onClick={() => { try { sessionStorage.setItem('ops-selected', JSON.stringify(row.original)) } catch {} router.push(`/?selected=${encodeURIComponent(row.original.id)}`) }} title={`Open ${row.original.id} on the board with its route`}
                  className="cursor-pointer border-b border-(--border) last:border-0 hover:bg-(--chip)/60">
                  {row.getAllCells().map((c) => (
                    <td key={c.id} className="px-4 py-3">{flexRender(c.column.columnDef.cell, c.getContext())}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="sticky bottom-[calc(var(--tabbar-h)+var(--safe-b)+14px)] z-30 mt-4 md:bottom-4">{pager('Pagination')}</div>
      </div>
    </section>
  )
}
