'use client'
import { ChevronDown, Inbox, Search, SlidersHorizontal, TriangleAlert, X } from 'lucide-react'
import { useEffect, useRef, useState, type Dispatch, type RefObject, type SetStateAction } from 'react'
import { CountUp, ReadOnlyPill, StatusBadge, coords, distanceKm, relativeTime, waitingLabel } from '@/features/ui/shared'
import { zoneFor } from '@/shared/logic'
import { type ServiceRequest, STATUSES } from '@/shared/types'
import { setParams, type RequestList } from './shared'

type Props = {
  board: { data?: RequestList; isError: boolean; isPending: boolean; failureCount?: number }
  providersError: boolean; boardRows: ServiceRequest[]; isViewer: boolean
  query: string; statusFilter: string; now: number
  selectedId: string | null; hoveredId: string | null
  setHoveredId: Dispatch<SetStateAction<string | null>>
  flash: Record<string, number>; cardEls: RefObject<Map<string, HTMLElement>>
  searchRef: RefObject<HTMLInputElement | null>
  timerRef: RefObject<ReturnType<typeof setTimeout> | undefined>
  clearFilters: () => void; retry: () => void
  selectRequest: (r: ServiceRequest) => void
  dragY: number | null; sheetBase: number
  onSheetDown: (e: React.PointerEvent) => void
  onSheetMove: (e: React.PointerEvent) => void
  onSheetUp: () => void
  setSheet: Dispatch<SetStateAction<'peek' | 'half' | 'full'>>
}

export function BoardPanel({ board, providersError, boardRows, isViewer, query, statusFilter, now, selectedId, hoveredId, setHoveredId, flash, cardEls, searchRef, timerRef, clearFilters, retry, selectRequest, dragY, sheetBase, onSheetDown, onSheetMove, onSheetUp, setSheet }: Props) {
  const [showChips, setShowChips] = useState(true)
  const listRef = useRef<HTMLDivElement>(null)
  const seenIds = useRef<Set<string> | null>(null)
  const [newCount, setNewCount] = useState(0)
  useEffect(() => {
    if (seenIds.current === null) { seenIds.current = new Set(boardRows.map((r) => r.id)); return }
    const fresh = boardRows.filter((r) => !seenIds.current!.has(r.id))
    fresh.forEach((r) => seenIds.current!.add(r.id))
    if (fresh.length && (listRef.current?.scrollTop ?? 0) > 80) setNewCount((n) => n + fresh.length)
  }, [boardRows])
  const providers = { isError: providersError }
  return (
    <div data-tour="board" className={`glass-panel mobile-sheet absolute inset-x-0 bottom-0 z-20 flex h-[86%] w-full shrink-0 flex-col overflow-hidden rounded-t-[28px] rounded-b-none shadow-(--shadow-float) md:relative md:inset-auto md:z-10 md:h-[42%] md:max-h-none md:shrink-0 md:rounded-[28px] lg:h-auto lg:max-h-none lg:w-[320px] xl:w-[384px] ${dragY!==null?'dragging':''}`}
      style={{ transform: undefined, ['--sheet-y' as string]: `${dragY ?? sheetBase}%` }}>
      <div className="cursor-grab px-5 pt-2.5 pb-3 active:cursor-grabbing md:cursor-auto md:pt-6" style={{touchAction:'none'}}
        onPointerDown={onSheetDown} onPointerMove={onSheetMove} onPointerUp={onSheetUp} role="button" aria-label="Drag to resize request board" tabIndex={0}
        onKeyDown={(e)=>{ if(e.key==='ArrowUp') setSheet(s=>s==='peek'?'half':'full'); if(e.key==='ArrowDown') setSheet(s=>s==='full'?'half':'peek') }}>
        <div className="sheet-handle mb-2.5 md:hidden" aria-hidden />
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="text-[20px] leading-6 font-extrabold tracking-[-0.02em]">Request Board</h1>
          {isViewer && <ReadOnlyPill />}
          <span className="ml-auto text-xs font-medium text-(--muted)"><CountUp value={board.data?.meta.total} /> {(query || statusFilter) ? 'matching requests' : 'requests total'}</span>
        </div>
        {isViewer && (
          <p className="mt-2 text-xs text-(--muted)">You can view the board, table, details and live map. Only an operations admin can cancel a pending request.</p>
        )}
        <div className="mt-4 flex items-center gap-2">
          <label className="relative flex-1">
            <Search size={16} className="pointer-events-none absolute top-1/2 left-3.5 -translate-y-1/2 text-(--muted)" aria-hidden />
            <input ref={searchRef} aria-label="Search requests" placeholder="Search  (Ctrl+K)" defaultValue={query} maxLength={100}
              className="h-11 w-full rounded-full border border-transparent bg-(--chip) pr-9 pl-10 text-sm outline-none placeholder:text-(--muted) focus:border-(--accent) focus:bg-(--card) focus:ring-2 focus:ring-(--accent)/45"
              onChange={(e) => {
                const q = e.target.value
                clearTimeout(timerRef.current)
                timerRef.current = setTimeout(() => setParams({ q }), 300)
              }} />
            {query && (
              <button type="button" aria-label="Clear search" onClick={() => { if (searchRef.current) searchRef.current.value = ''; setParams({ q: '' }) }}
                className="absolute top-1/2 right-1 flex h-11 w-11 md:h-11 md:w-11 -translate-y-1/2 items-center justify-center rounded-full text-(--muted) transition hover:bg-(--border) hover:text-(--text) focus-visible:outline-2 focus-visible:outline-(--accent)">
                <X size={14} />
              </button>
            )}
          </label>
          <button type="button" aria-label="Toggle status filters" aria-expanded={showChips}
            onClick={() => setShowChips((v) => !v)}
            className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-full transition focus-visible:outline-2 focus-visible:outline-(--accent) ${showChips ? 'bg-(--chip) text-(--text)' : 'bg-(--chip) text-(--muted) hover:text-(--text)'}`}>
            <SlidersHorizontal size={16} />
          </button>
        </div>
        {showChips && (<div className="mt-3 flex flex-wrap items-center gap-2" role="group" aria-label="Filter by status">
          {STATUSES.map((s) => {
            const active = statusFilter === s
            return (
              <button key={s} type="button" aria-pressed={active}
                onClick={() => setParams({ status: active ? '' : s })}
                className={`inline-flex min-h-11 items-center gap-2 rounded-full border px-4 md:min-h-11 md:px-3 text-xs font-medium capitalize transition focus-visible:outline-2 focus-visible:outline-(--accent) ${
                  active ? 'border-(--accent) bg-(--accent)/10 text-(--accent)' : 'border-(--border) bg-(--card) text-(--muted) hover:text-(--text)'}`}>
                {s[0].toUpperCase() + s.slice(1)}{active && <X size={12} aria-hidden />}
              </button>
            )
          })}
          {(statusFilter || query) ? (
            <button type="button" onClick={clearFilters} className="flex min-h-11 shrink-0 items-center px-2 text-xs font-semibold text-(--accent) hover:underline md:min-h-0">Clear all</button>
          ) : (
            <ChevronDown size={14} className="ml-0.5 text-(--muted)" aria-hidden />
          )}
        </div>)}
      </div>

      <div ref={listRef} className="nice-scroll min-h-0 flex-1 overflow-y-auto px-4 pb-[calc(var(--tabbar-h)+var(--safe-b)+20px)] outline-none md:pb-4" aria-label="Requests list. Use arrow keys to move, Enter to open details."
        tabIndex={0}
        onKeyDown={(e) => {
          if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp' && e.key !== 'Enter') return
          e.preventDefault()
          const idx = boardRows.findIndex((r) => r.id === (hoveredId ?? selectedId))
          if (e.key === 'Enter') { const r = boardRows[idx]; if (r) selectRequest(r); return }
          const next = boardRows[Math.min(boardRows.length - 1, Math.max(0, idx + (e.key === 'ArrowDown' ? 1 : -1)))]
          if (next) { setHoveredId(next.id); selectRequest(next) }
        }}>
        {(board.isError || providers.isError || ((board.failureCount ?? 0) > 0 && !board.data)) && (
          <p role="alert" className="rounded-[20px] bg-(--card) p-4 text-sm">Requests could not be loaded — the connection or session may have dropped. Nothing was changed; retry to reload the board.{' '}
            <button className="inline-flex min-h-11 items-center px-2 font-semibold text-(--accent) hover:underline" onClick={retry}>Retry</button></p>
        )}
        {board.isPending && (
          <div role="status" aria-label="Loading requests" className="flex flex-col gap-3">
            {[0,1,2].map((i) => (
              <div key={i} className="rounded-[20px] border border-(--border) bg-(--card) p-4">
                <div className="skeleton h-4 w-32 rounded-full" />
                <div className="skeleton mt-3 h-3.5 w-full rounded-full" />
                <div className="skeleton mt-3 h-3.5 w-2/3 rounded-full" />
              </div>
            ))}
          </div>
        )}
        {board.data?.data.length === 0 && (
          <div className="pop-in rounded-[20px] border border-dashed border-(--border) bg-(--card) p-8 text-center">
            <span className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-(--accent)/10 text-(--accent)"><Inbox size={26} aria-hidden /></span>
            <p className="mt-3 font-semibold">No matching requests</p>
            <p className="mt-1 text-sm text-(--muted)">Try a different search or status filter.</p>
            <button type="button" onClick={clearFilters} className="btn-primary mt-4 rounded-full px-5 py-2 text-sm font-semibold text-white">Clear filters</button>
          </div>
        )}
        {newCount > 0 && (
          <button type="button" onClick={() => { setNewCount(0); listRef.current?.scrollTo({ top: 0, behavior: 'smooth' }) }}
            className="pop-in mb-3 flex min-h-11 w-full items-center justify-center rounded-full bg-accent-solid px-4 text-sm font-bold text-white">
            {newCount} new request{newCount === 1 ? '' : 's'} — show
          </button>
        )}
        <ul className="flex flex-col gap-2">
          {boardRows.map((r, i) => {
            const isSel = selectedId === r.id
            const pickupZone = r.zone ?? zoneFor(r.pickup)?.name ?? 'Out of zone'
            const destZone = zoneFor(r.destination)?.name ?? 'Out of zone'
            return (
              <li key={r.id}>
                <button type="button" ref={(el) => { if (el) cardEls.current.set(r.id, el); else cardEls.current.delete(r.id) }}
                  onClick={() => selectRequest(r)} aria-pressed={isSel}
                  aria-label={`${r.id}, ${r.customerName}, ${r.status}${isSel ? ', selected' : ''}`}
                  style={{ animationDelay: `${Math.min(i, 8) * 40}ms` }}
                  onMouseEnter={() => setHoveredId(r.id)} onMouseLeave={() => setHoveredId(null)}
                  className={`card-lift relative block w-full overflow-hidden rounded-[16px] border bg-(--card) px-4 py-3 text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--accent) ${
                    flash[r.id] ? 'card-flash' : ''} ${
                    isSel ? 'border-(--accent)' : hoveredId === r.id ? 'border-(--accent)/60' : 'border-(--border)'}`}>
                  {isSel && <span className="absolute inset-y-2 left-0 w-[5px] rounded-r-full bg-(--accent-solid)" aria-hidden />}
                  <span className="flex items-start justify-between gap-3">
                    <span className="min-w-0">
                      <span className="block truncate text-[15px] font-bold">{r.customerName}</span>
                      <span className="mt-0.5 block truncate text-xs text-(--muted)">{r.id} · {pickupZone} → {destZone}</span>
                    </span>
                    <span className="flex shrink-0 flex-col items-end gap-1">
                      <StatusBadge status={r.status} />
                      <span className="text-xs text-(--muted)">
                        {r.status === 'pending' ? `waiting ${waitingLabel(r.createdAt, now)}` : relativeTime(r.updatedAt, now)}
                      </span>
                    </span>
                  </span>
                  <span className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-(--muted)">
                    <span className="font-semibold text-(--text)">{r.provider?.name ?? 'Not assigned'}</span>
                    <span aria-hidden>·</span><span>{distanceKm(r.pickup, r.destination)} km</span>
                    {r.priceEgp != null && <><span aria-hidden>·</span><span>EGP {r.priceEgp}</span></>}
                    {r.status === 'pending' && now - Date.parse(r.createdAt) > 30 * 60_000 && (
                      <span className="tone-cancelled inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-bold">
                        <TriangleAlert size={12} aria-hidden /> SLA breach
                      </span>
                    )}
                  </span>
                  {r.status === 'pending' && (
                    <span className="sla-track mt-2 block" role="progressbar" aria-label="Waiting time toward 30 minute SLA" aria-valuemin={0} aria-valuemax={30} aria-valuenow={Math.min(30, Math.round((now - Date.parse(r.createdAt)) / 60000))}>
                      <span className={`sla-fill block ${now - Date.parse(r.createdAt) > 30 * 60_000 ? 'bad' : now - Date.parse(r.createdAt) > 20 * 60_000 ? 'warn' : ''}`}
                        style={{ transform: `scaleX(${Math.min(1, (now - Date.parse(r.createdAt)) / (30 * 60_000))})` }} />
                    </span>
                  )}
                  <span className="mt-1.5 block text-xs text-(--muted)">{coords(r.pickup)} → {coords(r.destination)}</span>
                </button>
              </li>
            )
          })}
        </ul>
      </div>
    </div>
  )
}
