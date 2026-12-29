'use client'
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { type ColumnDef, flexRender, rowPaginationFeature, rowSortingFeature, tableFeatures, useTable } from '@tanstack/react-table'
import { Box, Check, PanelLeftClose, PanelLeftOpen, ChevronDown, ChevronLeft, ChevronRight, ChevronUp, Copy, Download, Inbox, Keyboard, Search, SlidersHorizontal, TriangleAlert, UserPlus, X } from 'lucide-react'
import Link from 'next/link'
import { useRouter, useSearchParams } from 'next/navigation'
import { useEffect, useMemo, useRef, useState } from 'react'
import { mergeList } from '@/features/live/merge'
import { useNotifications } from '@/features/live/LiveProvider'
import { RealMap } from '@/features/providers/RealMap'
import { CountUp, ProviderAvatar, ProviderBadge, ReadOnlyPill, STATUS_STYLE, StatusBadge, coords, distanceKm, fmtDate, fmtDay, prefersReducedMotion, relativeTime, useNow, waitingLabel } from '@/features/ui/shared'
import { api } from '@/lib/api'
import { type Provider, type RequestStatus, type Role, type ServiceRequest, STATUSES } from '@/shared/types'
import { AssignmentExplanation } from '@/features/copilot/Copilot'

const features = tableFeatures({ rowSortingFeature, rowPaginationFeature })
type List = { data: ServiceRequest[]; meta: { total: number; totalPages: number } }
const NONE: ServiceRequest[] = []

const columns: ColumnDef<typeof features, ServiceRequest>[] = [
  { accessorKey: 'id', header: 'ID', enableSorting: false,
    cell: (c) => <Link className="font-semibold text-(--accent) hover:underline" href={`/requests/${c.row.original.id}`}>{c.row.original.id}</Link> },
  { accessorKey: 'customerName', header: 'Customer' },
  { id: 'provider', header: 'Provider', enableSorting: false, accessorFn: (r) => r.provider?.name ?? '—' },
  { accessorKey: 'status', header: 'Status', cell: (c) => <StatusBadge status={c.row.original.status} /> },
  { accessorKey: 'createdAt', header: 'Created', cell: (c) => fmtDate(c.row.original.createdAt) },
  { accessorKey: 'updatedAt', header: 'Updated', cell: (c) => fmtDate(c.row.original.updatedAt) },
]

function setParams(changes: Record<string, string>) {
  const p = new URLSearchParams(location.search)
  if (!('page' in changes)) p.delete('page')
  for (const [k, v] of Object.entries(changes)) if (v) p.set(k, v); else p.delete(k)
  history.replaceState(null, '', `?${p}`)
}

export function Dashboard({ view = 'board' }: { view?: 'board' | 'table' }) {
  const params = useSearchParams()
  const router = useRouter()
  const rawPage = Number(params.get('page'))
  const page = Number.isInteger(rawPage) && rawPage >= 1 ? rawPage : 1
  const statusFilter = (STATUSES as readonly string[]).includes(params.get('status') ?? '') ? params.get('status')! : ''
  const query = (params.get('q') ?? '').slice(0, 100)
  const sortId = ['createdAt', 'updatedAt', 'customerName', 'status'].includes(params.get('sort') ?? '')
    ? params.get('sort')! : 'createdAt'
  const sorting = [{ id: sortId, desc: params.get('order') !== 'asc' }]
  const listParams = new URLSearchParams({ page: String(page), sort: sortId, order: sorting[0].desc ? 'desc' : 'asc' })
  if (query) listParams.set('q', query)
  if (statusFilter) listParams.set('status', statusFilter)
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  const dialog = useRef<HTMLDialogElement>(null)
  const client = useQueryClient()
  const now = useNow(15000)
  const [selectedId, setSelectedId] = useState<string | null>(() => params.get('selected'))
  const [selectedProvider, setSelectedProvider] = useState<Provider | null>(null)
  const [copied, setCopied] = useState(false)
  const [showChips, setShowChips] = useState(true)
  const [detailsOpen, setDetailsOpen] = useState(true)
  const [hoveredId, setHoveredId] = useState<string | null>(null)
  const [hoverProvider, setHoverProvider] = useState<Provider | null>(null)
  const [flash, setFlash] = useState<Record<string, number>>({})
  const [toasts, setToasts] = useState<{ id: number; text: string; ok: boolean }[]>([])
  const searchRef = useRef<HTMLInputElement>(null)
  const tableSearchRef = useRef<HTMLInputElement>(null)
  const cardEls = useRef(new Map<string, HTMLElement>())
  const detailsEl = useRef<HTMLDivElement>(null)
  const helpDialog = useRef<HTMLDialogElement>(null)
  const prevStatus = useRef<Map<string, RequestStatus>>(new Map())
  const { latest: latestEvent } = useNotifications()
  const [dismissedEvent, setDismissedEvent] = useState<string | null>(null)
  const [presenting, setPresenting] = useState(false)
  const [paletteOpen, setPaletteOpen] = useState(false)
  const [paletteQ, setPaletteQ] = useState('')
  const [paletteIdx, setPaletteIdx] = useState(0)
  const [tourStep, setTourStep] = useState<number | null>(null)
  const [sheet, setSheet] = useState<'peek'|'half'|'full'>('half')
  const [dragY, setDragY] = useState<number | null>(null)
  const dragStart = useRef<{y:number, base:number}|null>(null)
  const sheetBase = sheet==='peek' ? 62 : sheet==='half' ? 34 : 6
  const onSheetDown = (e: React.PointerEvent) => { if ((e.target as HTMLElement).closest('input,button,a')) return; dragStart.current={y:e.clientY, base:sheetBase}; (e.target as HTMLElement).setPointerCapture(e.pointerId) }
  const onSheetMove = (e: React.PointerEvent) => { if(!dragStart.current) return; const dvh=(e.clientY-dragStart.current.y)/window.innerHeight*100; setDragY(Math.min(70,Math.max(0,dragStart.current.base+dvh))) }
  const onSheetUp = () => { if(dragY===null){ setSheet(s=>s==='peek'?'half':s==='half'?'full':'peek') } else setSheet(dragY>48?'peek':dragY>20?'half':'full'); dragStart.current=null; setDragY(null) }
  const endTour = () => { setTourStep(null); try { localStorage.setItem('opsboard-tour-done','1') } catch {} }
  useEffect(() => {
    let t: ReturnType<typeof setTimeout> | undefined
    try { if (view === 'board' && !localStorage.getItem('opsboard-tour-done')) t = setTimeout(() => setTourStep(0), 600) } catch {}
    return () => clearTimeout(t)
  }, [view])
  useEffect(() => {
    if (tourStep === null) return
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') endTour() }
    addEventListener('keydown', onKey); return () => removeEventListener('keydown', onKey)
  })
  const island = latestEvent && latestEvent.id !== dismissedEvent ? latestEvent.text : null
  useEffect(() => {
    if (!latestEvent) return
    const t = setTimeout(() => setDismissedEvent(latestEvent.id), 3600)
    return () => clearTimeout(t)
  }, [latestEvent])
  const pushToast = (text: string, ok = true) => {
    const id = Date.now() + Math.random()
    setToasts((t) => [...t.filter((x) => x.text !== text).slice(-1), { id, text, ok }])
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 3200)
  }
  useEffect(() => () => clearTimeout(timer.current), [])

  const me = useQuery({ queryKey: ['me'], queryFn: () => api<{ data: { role: Role } }>('/api/auth/me') })
  const counts = useQuery({
    queryKey: ['requests', 'summary'],
    queryFn: () => api<{ data: Record<RequestStatus, number> & { slaBreaches: number; deliveriesToday: number; avgWaitingMinutes: number; slaCompliancePct: number } }>('/api/requests/summary'),
  })
  const boardParams = new URLSearchParams({ pageSize: '30', sort: statusFilter === 'pending' ? 'priority' : 'createdAt', order: 'desc' })
  if (query) boardParams.set('q', query)
  if (statusFilter) boardParams.set('status', statusFilter)
  const board = useQuery({
    queryKey: ['requests', 'board', query, statusFilter],
    queryFn: () => api<List>(`/api/requests?${boardParams}`),
    placeholderData: keepPreviousData,
    enabled: view === 'board',
  })
  const list = useQuery({
    queryKey: ['requests', 'list', listParams.toString()],
    queryFn: () => api<List>(`/api/requests?${listParams}`),
    placeholderData: keepPreviousData,
    enabled: view === 'table',
  })
  const providers = useQuery({
    queryKey: ['providers'],
    queryFn: () => api<{ data: Provider[] }>('/api/providers'),
    structuralSharing: (old, next) => ({
      data: mergeList((old as { data: Provider[] } | undefined)?.data, (next as { data: Provider[] }).data),
    }),
  })
  const totalPages = list.data?.meta.totalPages
  useEffect(() => {
    if (!list.isPlaceholderData && totalPages && page > totalPages) setParams({ page: String(totalPages) })
  }, [page, totalPages, list.isPlaceholderData])

  const boardRows = board.data?.data ?? NONE
  useEffect(() => {
    for (const r of boardRows) {
      const prev = prevStatus.current.get(r.id)
      if (prev && prev !== r.status) {
        setFlash((f) => ({ ...f, [r.id]: Date.now() }))
        pushToast(`${r.id} is now ${r.status}`)
      }
      prevStatus.current.set(r.id, r.status)
    }
  }, [boardRows])
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); setPaletteOpen(true); setPaletteQ(''); setPaletteIdx(0) }
      const typing = /INPUT|TEXTAREA|SELECT/.test((e.target as HTMLElement)?.tagName ?? '')
      if (!typing && e.key === '?' && !helpDialog.current?.open) { e.preventDefault(); helpDialog.current?.showModal() }
      if (e.key === 'Escape' && !typing && !dialog.current?.open && !helpDialog.current?.open) {
        setSelectedId(null); setSelectedProvider(null); setPresenting(false); setPaletteOpen(false)
      }
    }
    addEventListener('keydown', onKey)
    return () => removeEventListener('keydown', onKey)
  }, [])
  const cachedSelected = useMemo<ServiceRequest | null>(() => {
    if (!selectedId) return null
    try { const raw = sessionStorage.getItem('ops-selected'); const r = raw ? JSON.parse(raw) as ServiceRequest : null
      return r?.id === selectedId ? r : null } catch { return null }
  }, [selectedId])
  const selectedQuery = useQuery({
    queryKey: ['requests', 'one', selectedId],
    queryFn: () => api<{ data: ServiceRequest }>(`/api/requests/${selectedId}`),
    enabled: !!selectedId && view === 'board',
    retry: 2,
  })
  useEffect(() => {
    const known = boardRows.some((r) => r.id === selectedId) || !!cachedSelected
    if (selectedQuery.isError && !known) {
      // one-shot cleanup of a bad ?selected= id, driven by the query result
      // eslint-disable-next-line react-hooks/set-state-in-effect
      pushToast(`Request ${selectedId} was not found`, false)
      setSelectedId(null)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedQuery.isError])
  const selected = useMemo(
    () => boardRows.find((r) => r.id === selectedId) ?? list.data?.data.find((r) => r.id === selectedId) ?? selectedQuery.data?.data ?? cachedSelected,
    [boardRows, list.data, selectedId, selectedQuery.data, cachedSelected],
  )
  const liveProvider = selectedProvider
    ? providers.data?.data.find((p) => p.id === selectedProvider.id) ?? selectedProvider
    : null
  const isAdmin = me.data?.data.role === 'admin'
  const isViewer = me.data?.data.role === 'viewer'

  // No auto-select: opens on overview; details only after a user click.

  const cancel = useMutation({
    mutationFn: (id: string) => api(`/api/requests/${id}/cancel`, { method: 'POST' }),
    onSuccess: (_d, id) => pushToast(`${id} cancelled`),
    onError: (e) => pushToast(e.message, false),
    onSettled: async () => { await client.invalidateQueries({ queryKey: ['requests'] }); dialog.current?.close() },
  })

  const assign = useMutation({
    mutationFn: (id: string) => api<{ data: ServiceRequest }>(`/api/requests/${id}/assign-nearest`, { method: 'POST' }),
    onSuccess: (res) => pushToast(`${res.data.id} assigned to ${res.data.provider?.name ?? 'nearest provider'}`),
    onError: (e) => pushToast(e.message, false),
    onSettled: async () => { await client.invalidateQueries({ queryKey: ['requests'] }); await client.invalidateQueries({ queryKey: ['providers'] }) },
  })

  const reassign = useMutation({
    mutationFn: (id: string) => api<{ data: ServiceRequest }>(`/api/requests/${id}/reassign`, { method: 'POST' }),
    onSuccess: (res) => pushToast(`${res.data.id} transferred to ${res.data.provider?.name ?? 'replacement courier'}`),
    onError: (e) => pushToast(e.message, false),
    onSettled: async () => { await client.invalidateQueries({ queryKey: ['requests'] }); await client.invalidateQueries({ queryKey: ['providers'] }) },
  })

  const exportCsv = async () => {
    const params = new URLSearchParams({ pageSize: '50', sort: sorting[0].id, order: sorting[0].desc ? 'desc' : 'asc' })
    if (query) params.set('q', query)
    if (statusFilter) params.set('status', statusFilter)
    try {
      const first = await api<List>(`/api/requests?${params}`)
      const data = [...first.data]
      for (let p = 2; p <= first.meta.totalPages; p++) {
        params.set('page', String(p))
        data.push(...(await api<List>(`/api/requests?${params}`)).data)
      }
      const esc = (v: string) => `"${v.replace(/"/g, '""')}"`
      const csv = [['ID','Customer','Provider','Status','Created','Updated'].join(','),
        ...data.map((r) => [r.id, r.customerName, r.provider?.name ?? '', r.status, r.createdAt, r.updatedAt].map(esc).join(','))].join('\n')
      const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }))
      const a = document.createElement('a'); a.href = url; a.download = 'requests.csv'; a.click()
      URL.revokeObjectURL(url)
      pushToast(`Exported ${data.length} requests to CSV`)
    } catch (e) { pushToast(e instanceof Error ? e.message : 'Export failed', false) }
  }

  const table = useTable({
    features, columns, data: list.data?.data ?? NONE, rowCount: list.data?.meta.total,
    manualSorting: true, manualPagination: true, enableSortingRemoval: false,
    state: { sorting, pagination: { pageIndex: page - 1, pageSize: 10 } },
    onSortingChange: (u) => {
      const [s] = typeof u === 'function' ? u(sorting) : u
      if (s) setParams({ sort: s.id, order: s.desc ? 'desc' : 'asc' })
    },
  })
  const retry = () => { list.refetch(); counts.refetch(); board.refetch(); providers.refetch() }
  // Calm details transition: panel width animates in layout, inner card
  // fades/slides in (keyed by selection). No cloned-card FLIP — it fought
  // the width transition + map resize and landed on a stale rect.
  const closeTimer = useRef<ReturnType<typeof setTimeout>>(undefined)
  const [closing, setClosing] = useState(false)
  const selectRequest = (r: ServiceRequest) => {
    cancel.reset(); assign.reset(); reassign.reset()
    clearTimeout(closeTimer.current); setClosing(false)
    setSelectedId(r.id); setSelectedProvider(null); setDetailsOpen(true)
  }
  const closeSelection = (clear: () => void) => {
    if (prefersReducedMotion()) { clear(); return }
    clearTimeout(closeTimer.current); setClosing(true)
    closeTimer.current = setTimeout(() => { setClosing(false); clear() }, 200)
  }
  const closeDetails = () => closeSelection(() => setSelectedId(null))
  const closeProvider = () => closeSelection(() => setSelectedProvider(null))
  const clearFilters = () => { if (searchRef.current) searchRef.current.value = ''; if (tableSearchRef.current) tableSearchRef.current.value = ''; setParams({ q: '', status: '' }) }

  return (
    <div className="flex flex-col">
      {/* ===== Routex main screen ===== */}
      {view === 'board' && (<section className="relative flex h-[calc(100dvh-var(--safe-t)-60px-var(--tabbar-h)-var(--safe-b))] flex-col overflow-hidden md:h-dvh md:gap-3 md:overflow-hidden md:p-3 lg:h-dvh lg:min-h-[640px] lg:flex-row lg:gap-4 lg:p-4 lg:pl-1" aria-label="Request board and live map">
        {/* Floating board card */}
        {!presenting && (<div data-tour="board" className={`glass-panel mobile-sheet absolute inset-x-0 bottom-0 z-20 flex h-[86%] w-full shrink-0 flex-col overflow-hidden rounded-t-[28px] rounded-b-none shadow-(--shadow-float) md:relative md:inset-auto md:z-10 md:h-[42%] md:max-h-none md:shrink-0 md:rounded-[28px] lg:h-auto lg:max-h-none lg:w-[320px] xl:w-[384px] ${dragY!==null?'dragging':''}`}
          style={{ transform: undefined, ['--sheet-y' as string]: `${dragY ?? sheetBase}%` }}>
          <div className="cursor-grab px-5 pt-2.5 pb-3 active:cursor-grabbing md:cursor-auto md:pt-6" style={{touchAction:'none'}}
            onPointerDown={onSheetDown} onPointerMove={onSheetMove} onPointerUp={onSheetUp} role="button" aria-label="Drag to resize request board" tabIndex={0}
            onKeyDown={(e)=>{ if(e.key==='ArrowUp') setSheet(s=>s==='peek'?'half':'full'); if(e.key==='ArrowDown') setSheet(s=>s==='full'?'half':'peek') }}>
            <div className="sheet-handle mb-2.5 md:hidden" aria-hidden />
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-[20px] leading-6 font-extrabold tracking-[-0.02em]">Request Board</h1>
              {isViewer && <ReadOnlyPill />}
              <span className="ml-auto text-xs font-medium text-(--muted)"><CountUp value={board.data?.meta.total} /> requests</span>
            </div>
            {isViewer && (
              <p className="mt-2 text-xs text-(--muted)">You can view the board, table, details and live map. Only an operations admin can cancel a pending request.</p>
            )}
            <div className="mt-4 flex items-center gap-2">
              <label className="relative flex-1">
                <Search size={16} className="pointer-events-none absolute top-1/2 left-3.5 -translate-y-1/2 text-(--muted)" aria-hidden />
                <input ref={searchRef} aria-label="Search requests" placeholder="Search  (Ctrl+K)" defaultValue={query} maxLength={100}
                  className="h-11 w-full rounded-full border border-transparent bg-(--chip) pr-9 pl-10 text-sm outline-none placeholder:text-(--muted) focus:border-(--accent)/50 focus:bg-(--card) focus:ring-2 focus:ring-(--accent)/20"
                  onChange={(e) => {
                    const q = e.target.value
                    clearTimeout(timer.current)
                    timer.current = setTimeout(() => setParams({ q }), 300)
                  }} />
                {query && (
                  <button type="button" aria-label="Clear search" onClick={() => { if (searchRef.current) searchRef.current.value = ''; setParams({ q: '' }) }}
                    className="absolute top-1/2 right-1 flex h-11 w-11 md:h-6 md:w-6 -translate-y-1/2 items-center justify-center rounded-full text-(--muted) transition hover:bg-(--border) hover:text-(--text) focus-visible:outline-2 focus-visible:outline-(--accent)">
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
                    className={`inline-flex min-h-11 items-center gap-2 rounded-full border px-4 md:min-h-8 md:px-3 text-xs font-medium capitalize transition focus-visible:outline-2 focus-visible:outline-(--accent) ${
                      active ? 'border-(--accent) bg-(--accent)/10 text-(--accent)' : 'border-(--border) bg-(--card) text-(--muted) hover:text-(--text)'}`}>
                    {s}{active && <X size={12} aria-hidden />}
                  </button>
                )
              })}
              {(statusFilter || query) ? (
                <button type="button" onClick={clearFilters} className="flex min-h-11 shrink-0 items-center px-2 text-xs font-semibold text-(--accent) hover:underline md:min-h-0">Clear All</button>
              ) : (
                <ChevronDown size={14} className="ml-0.5 text-(--muted)" aria-hidden />
              )}
            </div>)}
          </div>

          <div className="nice-scroll min-h-0 flex-1 overflow-y-auto px-4 pb-[calc(var(--tabbar-h)+var(--safe-b)+20px)] outline-none md:pb-4" aria-label="Requests list. Use arrow keys to move, Enter to open details."
            tabIndex={0}
            onKeyDown={(e) => {
              if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp' && e.key !== 'Enter') return
              e.preventDefault()
              const idx = boardRows.findIndex((r) => r.id === (hoveredId ?? selectedId))
              if (e.key === 'Enter') { const r = boardRows[idx]; if (r) selectRequest(r); return }
              const next = boardRows[Math.min(boardRows.length - 1, Math.max(0, idx + (e.key === 'ArrowDown' ? 1 : -1)))]
              if (next) { setHoveredId(next.id); selectRequest(next) }
            }}>
            {(board.isError || providers.isError) && (
              <p role="alert" className="rounded-[20px] bg-(--card) p-4 text-sm">Could not load data.{' '}
                <button className="font-semibold text-(--accent) hover:underline" onClick={retry}>Retry</button></p>
            )}
            {board.isPending && (
              <div role="status" aria-label="Loading requests" className="flex flex-col gap-3">
                {[0,1,2].map((i) => (
                  <div key={i} className="rounded-[20px] border border-(--border) bg-(--card) p-4">
                    <div className="skeleton h-4 w-24 rounded-full" />
                    <div className="skeleton mt-4 h-3.5 w-full rounded-full" />
                    <div className="skeleton mt-4 h-10 rounded-full" />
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
            <ul className="flex flex-col gap-3">
              {boardRows.map((r, i) => {
                const isSel = selectedId === r.id
                return (
                  <li key={r.id}>
                    <article ref={(el) => { if (el) cardEls.current.set(r.id, el); else cardEls.current.delete(r.id) }} onClick={() => selectRequest(r)} key={flash[r.id] ?? r.id}
                      style={{ animationDelay: `${Math.min(i, 8) * 45}ms` }}
                      onMouseEnter={() => setHoveredId(r.id)} onMouseLeave={() => setHoveredId(null)}
                      className={`card-lift rise-in relative cursor-pointer overflow-hidden rounded-[20px] border bg-(--card) p-4 shadow-(--shadow-card) hover:shadow-[0_14px_34px_rgba(16,24,40,.14)] ${
                        flash[r.id] ? 'card-flash' : ''} ${
                        isSel ? 'border-(--accent)/50 shadow-[inset_0_0_0_1px_rgba(47,107,255,.35),0_14px_34px_rgba(47,107,255,.14)]' : hoveredId === r.id ? 'border-(--accent)/40' : 'border-(--border)'}`}>
                      {isSel && <span className="absolute inset-y-2 left-0 w-[5px] rounded-r-full bg-(--accent)" aria-hidden />}
                      <div className="flex items-start justify-between gap-3">
                        <span className="flex items-center gap-2 text-xs font-medium text-(--muted)">
                          <span className="flex h-6 w-6 items-center justify-center rounded-full bg-(--chip) text-(--muted)"><Box size={14} aria-hidden /></span>
                          {r.id}
                        </span>
                        <span className="text-right">
                          <span className="text-[20px] leading-none font-bold tracking-tight capitalize" style={{ color: STATUS_STYLE[r.status].text }}>
                            {r.status}
                          </span>
                          <span className="mt-1 block text-[11px] text-(--muted)">
                            {r.status === 'pending' ? `waiting ${waitingLabel(r.createdAt, now)}` : `${r.customerName} · ${relativeTime(r.updatedAt, now)}`}
                          </span>
                          {r.status === 'pending' && (
                            <span className="sla-track mt-2 block w-24" role="progressbar" aria-label="Waiting time toward 30 minute SLA" aria-valuemin={0} aria-valuemax={30} aria-valuenow={Math.min(30, Math.round((now - Date.parse(r.createdAt)) / 60000))}>
                              <span className={`sla-fill block ${now - Date.parse(r.createdAt) > 30 * 60_000 ? 'bad' : now - Date.parse(r.createdAt) > 20 * 60_000 ? 'warn' : ''}`}
                                style={{ width: `${Math.min(100, ((now - Date.parse(r.createdAt)) / (30 * 60_000)) * 100)}%` }} />
                            </span>
                          )}
                          {r.status === 'pending' && now - Date.parse(r.createdAt) > 30 * 60_000 && (
                            <span className="mt-2 inline-flex items-center gap-1 rounded-full bg-red-500/12 px-2 py-0.5 text-[10.5px] font-bold text-red-600">
                              <TriangleAlert size={12} aria-hidden /> SLA breach
                            </span>
                          )}
                        </span>
                      </div>
                      <div className="mt-3 flex items-center gap-2 text-[13px]">
                        <span className="min-w-0">
                          <span className="block font-semibold">Pickup</span>
                          <span className="block text-[11px] text-(--muted)">{coords(r.pickup)} · {fmtDay(r.createdAt)}</span>
                        </span>
                        <span className="relative mx-1 flex-1" aria-hidden>
                          <span className="absolute top-1/2 right-0 left-0 h-px bg-(--border)" />
                          <span className="absolute top-1/2 left-0 h-1.5 w-1.5 -translate-y-1/2 rounded-full bg-(--text)" />
                          <span className="absolute top-1/2 right-0 h-1.5 w-1.5 -translate-y-1/2 rounded-full bg-(--text)" />
                          <span className="relative mx-auto block w-fit bg-(--card) px-1.5 text-[11px] text-(--muted)">{distanceKm(r.pickup, r.destination)} km</span>
                        </span>
                        <span className="min-w-0 text-right">
                          <span className="block font-semibold">Destination</span>
                          <span className="block text-[11px] text-(--muted)">{coords(r.destination)} · {fmtDay(r.updatedAt)}</span>
                        </span>
                      </div>
                      <button type="button" onClick={(e) => { e.stopPropagation(); selectRequest(r) }}
                        className="btn-primary mt-4 h-10 w-full rounded-full text-sm font-semibold text-white transition active:scale-[.98] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--accent)">
                        View Details
                      </button>
                    </article>
                  </li>
                )
              })}
            </ul>
          </div>
        </div>

        )}
        {/* Map + floating details (details shrinks the map on desktop, bottom sheet on mobile) */}
        <div className="relative flex min-h-0 flex-1 md:min-h-0">
          <div data-tour="map" className="fade-in relative min-w-0 flex-1">
            <RealMap providers={providers.data?.data ?? []} selected={selected}
              hovered={boardRows.find((r) => r.id === hoveredId) ?? null}
              selectedProvider={liveProvider}
              hoveredProvider={hoverProvider}
              onSelectProvider={(p) => { clearTimeout(closeTimer.current); setClosing(false); setSelectedProvider(p); setSelectedId(null); setDetailsOpen(true) }}
              onSelectRequest={selectRequest}
              onHoverProvider={setHoverProvider} now={now}
              requests={boardRows}
              detailsOpen={!!(selected || liveProvider) && detailsOpen}
 />
            <button type="button" onClick={() => setPresenting(v=>!v)} aria-label={presenting?'Exit presentation mode':'Presentation mode: map full width'}
              className="capsule absolute right-4 bottom-[152px] z-[600] hidden h-11 w-11 md:flex items-center justify-center rounded-full transition hover:scale-105 active:scale-95 focus-visible:outline-2 focus-visible:outline-(--accent)">
              {presenting ? <PanelLeftOpen size={16} aria-hidden /> : <PanelLeftClose size={16} aria-hidden />}
            </button>
            {providers.isPending && <p role="status" className="capsule absolute top-4 left-4 z-[600] rounded-full px-4 py-1.5 text-xs font-medium text-(--float-muted)">Loading providers…</p>}
            <div aria-live="polite" className={`capsule pointer-events-none absolute top-3 left-1/2 z-[600] flex -translate-x-1/2 md:top-4 items-center gap-2 rounded-full font-semibold whitespace-nowrap transition-all duration-500 [transition-timing-function:cubic-bezier(.34,1.4,.64,1)] motion-reduce:transition-none ${
              island ? 'max-w-[86%] px-5 py-3 text-[13px] opacity-100' : 'max-w-[120px] px-4 py-2 text-[11px] opacity-90'}`}>
              <span className="live-dot h-2 w-2 shrink-0 rounded-full bg-emerald-400" aria-hidden />
              <span key={island ?? 'live'} className="number-breathe truncate tabular-nums">{island ?? 'Live'}</span>
            </div>
          </div>

          <aside aria-label="Selection details"
            className={`details-slide fixed inset-x-0 bottom-[calc(var(--tabbar-h)+var(--safe-b)+6px)] z-[650] max-h-[calc(100dvh-var(--safe-t)-140px)] md:inset-x-auto md:right-4 md:top-4 md:bottom-4 md:w-[min(360px,calc(100vw-140px))] md:max-h-none lg:absolute lg:right-4 lg:top-4 lg:bottom-4 lg:w-[320px] xl:static xl:z-auto xl:h-full xl:max-h-none xl:shrink-0 xl:overflow-hidden ${
              selected || liveProvider
                ? 'sheet-in xl:ml-4 xl:w-[348px] xl:opacity-100'
                : 'pointer-events-none hidden xl:ml-0 xl:block xl:w-0 xl:opacity-0'
            }`}>
            <div ref={detailsEl} key={selected?.id ?? liveProvider?.id ?? 'none'} className={`glass nice-scroll details-enter max-h-[calc(100dvh-var(--safe-t)-140px)] w-full overflow-y-auto rounded-[28px] p-5 pb-6 md:h-full md:max-h-none md:pb-5 xl:w-[348px] lg:w-[320px] ${closing ? 'details-closing' : ''}`}>
            {selected ? (
            <article aria-label={`Details for ${selected.id}`}>
              <header className="flex items-center gap-2 text-xs text-(--muted)">
                <span>Request ID: <strong className="text-(--text)">{selected.id}</strong></span>
                <button type="button" aria-label="Copy request ID" className="rounded-full p-1 hover:bg-(--chip) focus-visible:outline-2 focus-visible:outline-(--accent)"
                  onClick={() => { navigator.clipboard?.writeText(selected.id); setCopied(true); setTimeout(() => setCopied(false), 1500) }}>
                  {copied ? <Check size={14} className="text-emerald-600" /> : <Copy size={14} />}
                </button>
                <span className="ml-auto"><StatusBadge status={selected.status} /></span>
                <button type="button" aria-label={detailsOpen ? 'Collapse details' : 'Expand details'} aria-expanded={detailsOpen}
                  onClick={() => setDetailsOpen((v) => !v)}
                  className="rounded-full p-1 hover:bg-(--chip) focus-visible:outline-2 focus-visible:outline-(--accent)">
                  {detailsOpen ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
                </button>
                <button type="button" aria-label="Close details" onClick={closeDetails}
                  className="rounded-full p-1 hover:bg-(--chip) focus-visible:outline-2 focus-visible:outline-(--accent)"><X size={16} /></button>
              </header>
              {detailsOpen && (<>
              <h2 className="mt-3 text-[28px] leading-8 font-extrabold tracking-[-0.02em]">{selected.customerName}</h2>
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <StatusBadge status={selected.status} />
                <span className="inline-flex items-center gap-2 rounded-full bg-[rgba(247,209,84,.35)] px-3 py-1 text-xs font-bold text-[#7a5b00]">
                  {selected.status === 'pending' ? `Waiting ${waitingLabel(selected.createdAt, now)}` : `Updated ${relativeTime(selected.updatedAt, now)}`}
                </span>
                {selected.provider && (
                  <span className="inline-flex items-center gap-2 rounded-full bg-[rgba(125,184,255,.30)] px-3 py-1 text-xs font-bold text-[#1d4fd0]">
                    {selected.provider.name}
                  </span>
                )}
                {isViewer && <ReadOnlyPill />}
              </div>
              <div className="mt-4 grid grid-cols-3 gap-2 text-center" aria-label="Request statistics">
                {([
                  [<><CountUp value={Number(distanceKm(selected.pickup, selected.destination))} decimals={1} /> km</>, 'Distance'],
                  [selected.status === 'pending' ? waitingLabel(selected.createdAt, now) : waitingLabel(selected.createdAt, Date.parse(selected.updatedAt)), selected.status === 'pending' ? 'Waiting' : 'Duration'],
                  [relativeTime(selected.createdAt, now).replace(' ago', ''), 'Created ago'],
                ] as [React.ReactNode, string][]).map(([value, label]) => (
                  <div key={label} className="rounded-[20px] bg-(--chip)/70 px-1.5 py-2">
                    <span className="stat-value block">{value}</span>
                    <span className="mt-1 block text-[10.5px] font-medium text-(--muted)">{label}</span>
                  </div>
                ))}
              </div>
              <dl className="mt-2 flex flex-col text-sm">
                {[
                  ['Pickup', `${fmtDate(selected.createdAt)} · ${relativeTime(selected.createdAt, now)}`, coords(selected.pickup)],
                  ['Destination', fmtDate(selected.updatedAt), coords(selected.destination)],
                ].map(([label, value, sub]) => (
                  <div key={label} className="border-b border-(--border) py-2">
                    <dt className="text-[11px] text-(--muted)">{label}</dt>
                    <dd className="mt-0.5 text-[13.5px] font-semibold">{value}
                      {sub && <span className="block text-[12.5px] font-medium text-(--text)/75">{sub}</span>}</dd>
                  </div>
                ))}
                <div className="flex items-center gap-2 py-2">
                  <div className="min-w-0 flex-1">
                    <dt className="text-[11px] text-(--muted)">Provider</dt>
                    <dd className="mt-0.5 truncate text-[13.5px] font-semibold">{selected.provider?.name ?? 'Not assigned yet'}</dd>
                  </div>
                </div>
              </dl>
              <div className="mt-4 flex flex-col gap-2 text-[12.5px]">
                {selected.priceEgp != null && <p className="rounded-[20px] bg-(--chip)/70 px-4 py-2">Price <strong>EGP {selected.priceEgp}</strong> · {selected.zone}{selected.outOfZone ? ' (out-of-zone rate)' : ''}</p>}
                {selected.etaLow != null && selected.status === 'accepted' && <p className="rounded-[20px] bg-(--chip)/70 px-4 py-2">ETA <strong>{selected.etaLow}–{selected.etaHigh} min</strong>{selected.etaHigh && selected.etaHigh > 35 ? ' · delay risk, customer notified early' : ''}</p>}
                {selected.provider && <AssignmentExplanation requestId={selected.id} fallback={selected.dispatchReason} />}
                {selected.batchId && <p className="rounded-[20px] bg-(--chip)/70 px-4 py-2">Batched trip {selected.batchId} · stop {selected.batchStop}</p>}
                {selected.proofCode && selected.status === 'completed' && <p className="rounded-[20px] bg-(--chip)/70 px-4 py-2">Proof of delivery code <strong>{selected.proofCode}</strong></p>}
                <a href={`/track/${selected.id}`} target="_blank" rel="noreferrer" className="rounded-[20px] bg-(--chip)/70 px-4 py-2 font-semibold text-(--accent) hover:underline">Customer tracking link ↗</a>
              </div>
              <ol className="mt-5 flex flex-col" aria-label="Request timeline">
                {[
                  { label: 'Created', at: selected.createdAt, done: true },
                  { label: selected.provider ? `Assigned to ${selected.provider.name}` : 'Assigned', at: selected.acceptedAt, done: !!selected.acceptedAt },
                  { label: 'Picked up', at: selected.pickedUpAt, done: !!selected.pickedUpAt },
                  selected.status === 'cancelled'
                    ? { label: 'Cancelled', at: selected.cancelledAt, done: true }
                    : { label: 'Delivered', at: selected.completedAt, done: !!selected.completedAt },
                ].map((step, i, arr) => (
                  <li key={step.label} className="relative flex gap-3 pb-4 last:pb-0">
                    {i < arr.length - 1 && <span className={`absolute top-4 left-[5px] h-full w-0.5 rounded-full ${step.done ? 'bg-(--accent)/50' : 'bg-(--border)'}`} aria-hidden />}
                    <span className={`relative mt-1 h-3 w-3 shrink-0 rounded-full ring-4 ${step.done ? (step.label==='Cancelled' ? 'bg-red-500 ring-red-500/15' : 'bg-(--accent) ring-(--accent)/15') : 'bg-(--border) ring-transparent'}`} aria-hidden />
                    <span className="min-w-0 flex-1">
                      <span className={`block text-[13px] font-semibold ${step.done ? '' : 'text-(--muted)'}`}>{step.label}</span>
                      <span className="block text-[11px] text-(--muted)">{step.at ? `${fmtDate(step.at)} · ${relativeTime(step.at, now)}` : 'Waiting…'}</span>
                    </span>
                  </li>
                ))}
              </ol>
              {selected.provider && (() => { const cp = providers.data?.data.find(p=>p.id===selected.provider!.id); return cp ? (
                <p className="mt-2 rounded-[20px] bg-(--chip)/70 px-4 py-2 text-xs font-medium">Courier now: <strong>{cp.phase === 'to-pickup' ? 'heading to pickup' : cp.phase === 'delivering' ? 'delivering to destination' : cp.phase}</strong> · updated {relativeTime(cp.lastLocationAt, now)}</p>
              ) : null })()}
              {(cancel.error || assign.error || reassign.error) && <p role="alert" className="mt-2 text-sm text-red-600">{(cancel.error ?? assign.error ?? reassign.error)?.message}</p>}
              <div className="mt-4 flex flex-col gap-2">
                {isAdmin && selected.status === 'pending' && (<>
                  <button type="button" disabled={assign.isPending} onClick={() => { assign.reset(); assign.mutate(selected.id) }}
                    className="btn-primary flex w-full items-center justify-center gap-2 rounded-full py-3 text-sm font-semibold text-white transition active:scale-[.98] disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--accent)">
                    <UserPlus size={16} aria-hidden /> {assign.isPending ? 'Assigning…' : 'Assign Best Provider'}
                  </button>
                  <button type="button" onClick={() => { cancel.reset(); if (!dialog.current?.open) dialog.current?.showModal() }}
                    className="w-full rounded-full bg-(--secondary) py-3 text-sm font-semibold transition hover:opacity-80 active:scale-[.98] focus-visible:outline-2 focus-visible:outline-(--accent)">
                    Cancel Request
                  </button>
                </>)}
                {isAdmin && selected.status === 'accepted' && (
                  <button type="button" disabled={reassign.isPending} onClick={() => { reassign.reset(); reassign.mutate(selected.id) }}
                    className="w-full rounded-full bg-(--secondary) py-3 text-sm font-semibold transition hover:opacity-80 active:scale-[.98] disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-(--accent)">
                    {reassign.isPending ? 'Transferring…' : 'Reassign to best replacement'}
                  </button>
                )}
                {isViewer && (
                  <p className="rounded-[20px] bg-(--chip) px-4 py-3 text-center text-xs text-(--muted)">
                    Read-only: only an operations admin can assign, reassign or cancel a request.
                  </p>
                )}
              </div>
              </>)}
            </article>
            ) : liveProvider ? (
            <article aria-label={`Provider ${liveProvider.name}`}>
              <header className="flex items-center gap-2 text-xs text-(--muted)">
                <span>Provider: <strong className="text-(--text)">{liveProvider.id}</strong></span>
                <span className="ml-auto"><ProviderBadge status={liveProvider.status} stale={now - Date.parse(liveProvider.lastLocationAt) > 15_000} phase={liveProvider.phase} /></span>
                <button type="button" aria-label="Close provider details" onClick={closeProvider}
                  className="rounded-full p-1 hover:bg-(--chip) focus-visible:outline-2 focus-visible:outline-(--accent)"><X size={16} /></button>
              </header>
              <div className="mt-3 flex items-center gap-3">
                <ProviderAvatar id={liveProvider.id} name={liveProvider.name} size={52} />
                <h2 className="text-[24px] leading-7 font-extrabold tracking-[-0.02em]">{liveProvider.name}</h2>
              </div>
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <ProviderBadge status={liveProvider.status} stale={now - Date.parse(liveProvider.lastLocationAt) > 15_000} phase={liveProvider.phase} />
                <span className="inline-flex items-center rounded-full bg-[rgba(185,233,134,.45)] px-3 py-1 text-xs font-bold text-[#3f6212]">
                  Updated {relativeTime(liveProvider.lastLocationAt, now)}
                </span>
                {isViewer && <ReadOnlyPill />}
              </div>
              <div className="mt-4 grid grid-cols-3 gap-2 text-center" aria-label="Provider statistics">
                {[
                  [String(boardRows.filter((r) => r.provider?.id === liveProvider.id).length), 'Requests'],
                  [relativeTime(liveProvider.lastLocationAt, now).replace(' ago', ''), 'Last update'],
                  [liveProvider.status, 'Status'],
                ].map(([value, label]) => (
                  <div key={label} className="rounded-[20px] bg-(--chip)/70 px-1.5 py-2">
                    <span className="stat-value block capitalize">{value}</span>
                    <span className="mt-1 block text-[10.5px] font-medium text-(--muted)">{label}</span>
                  </div>
                ))}
              </div>
              <dl className="mt-2 flex flex-col text-sm">
                {[['Location', coords(liveProvider.location)],
                  ['Last location update', fmtDate(liveProvider.lastLocationAt)],
                  ...(liveProvider.status === 'busy'
                    ? [['Heading to', (() => { const job = boardRows.find((r) => r.status === 'accepted' && r.provider?.id === liveProvider.id); return job ? (liveProvider.phase === 'to-pickup' ? `${job.id} pickup · ${coords(job.pickup)}` : `${job.id} destination · ${coords(job.destination)}`) : '—' })()]]
                    : [])].map(([label, value]) => (
                  <div key={label} className="border-b border-(--border) py-2 last:border-0">
                    <dt className="text-[11px] text-(--muted)">{label}</dt>
                    <dd className="mt-0.5 font-semibold">{value}</dd>
                  </div>
                ))}
              </dl>
            </article>
            ) : null}
            </div>
          </aside>
        </div>
      </section>)}

      {/* ===== Summary + full table (own page: /requests) ===== */}
      {view === 'table' && (<section id="table" className="px-3 py-3 pb-[calc(var(--tabbar-h)+var(--safe-b)+24px)] md:pb-4 lg:px-4 lg:pl-1 lg:pb-6" aria-label="All requests">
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
                onChange={(e) => { const q = e.target.value; clearTimeout(timer.current); timer.current = setTimeout(() => setParams({ q }), 300) }} />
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
          <div className="mt-5 grid grid-cols-2 gap-3 min-[520px]:grid-cols-3" aria-label="Key performance indicators">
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
          <nav className="sticky bottom-[calc(var(--tabbar-h)+var(--safe-b)+14px)] z-30 mt-4 flex items-center justify-between gap-2 rounded-full border border-(--border) bg-(--card) p-1.5 shadow-(--shadow-float) md:static md:justify-start md:gap-3 md:border-0 md:bg-transparent md:p-0 md:shadow-none" aria-label="Pagination">
            <button type="button" disabled={page <= 1} onClick={() => setParams({ page: String(page - 1) })}
              className="inline-flex min-h-11 items-center gap-1 rounded-full bg-(--secondary) px-4 py-2 text-sm font-semibold transition enabled:hover:opacity-80 disabled:opacity-40 focus-visible:outline-2 focus-visible:outline-(--accent) md:min-h-9">
              <ChevronLeft size={16} aria-hidden /> Previous
            </button>
            <span className="text-sm text-(--muted)">Page {page} of {totalPages ?? '…'}</span>
            <button type="button" disabled={!totalPages || page >= totalPages} onClick={() => setParams({ page: String(page + 1) })}
              className="inline-flex min-h-11 items-center gap-1 rounded-full bg-(--secondary) px-4 py-2 text-sm font-semibold transition enabled:hover:opacity-80 disabled:opacity-40 focus-visible:outline-2 focus-visible:outline-(--accent) md:min-h-9">
              Next <ChevronRight size={16} aria-hidden />
            </button>
          </nav>
        </div>
      </section>)}

      {paletteOpen && (() => {
        const q = paletteQ.toLowerCase()
        const reqs = (view === 'table' ? (list.data?.data ?? []) : boardRows).filter(r=>!q||`${r.id} ${r.customerName} ${r.status}`.toLowerCase().includes(q)).slice(0,6)
        const provs = (providers.data?.data??[]).filter(p=>!q||`${p.id} ${p.name} ${p.status} ${p.phase}`.toLowerCase().includes(q)).slice(0,4)
        const items = [...reqs.map(r=>({kind:'request' as const, id:r.id, title:`${r.id} · ${r.customerName}`, sub:r.status, run:()=>{ if (view === 'table') { router.push(`/?selected=${encodeURIComponent(r.id)}`); return } clearTimeout(closeTimer.current);setClosing(false);setSelectedId(r.id);setSelectedProvider(null);setDetailsOpen(true)}})),
                       ...provs.map(p=>({kind:'provider' as const, id:p.id, title:p.name, sub:`${p.phase} · ${p.id}`, run:()=>{ if (view === 'table') { router.push('/map'); return } clearTimeout(closeTimer.current);setClosing(false);setSelectedProvider(p);setSelectedId(null);setDetailsOpen(true)}}))]
        return (
        <div className="fixed inset-0 z-[800] flex items-end justify-center bg-black/45 backdrop-blur-[2px] sm:items-start sm:p-4 sm:pt-[12vh]" role="dialog" aria-label="Command palette" onClick={()=>setPaletteOpen(false)}>
          <div className="glass sheet-in max-h-[86dvh] w-full max-w-lg overflow-hidden rounded-t-[28px] rounded-b-none shadow-(--shadow-float) sm:pop-in sm:rounded-[28px]" onClick={e=>e.stopPropagation()}>
            <input autoFocus value={paletteQ} onChange={e=>{setPaletteQ(e.target.value);setPaletteIdx(0)}} placeholder="Search requests and providers…"
              aria-label="Search requests and providers"
              onKeyDown={e=>{
                if(e.key==='ArrowDown'){e.preventDefault();setPaletteIdx(i=>Math.min(items.length-1,i+1))}
                if(e.key==='ArrowUp'){e.preventDefault();setPaletteIdx(i=>Math.max(0,i-1))}
                if(e.key==='Enter'&&items[paletteIdx]){items[paletteIdx].run();setPaletteOpen(false)}
                if(e.key==='Escape')setPaletteOpen(false)
              }}
              className="h-14 w-full bg-transparent px-5 py-4 text-[15px] sm:h-auto font-medium outline-none placeholder:text-(--muted)" />
            <ul className="nice-scroll max-h-[52dvh] overflow-y-auto border-t border-(--border) p-2 pb-[calc(var(--safe-b)+8px)] sm:max-h-[320px] sm:pb-2">
              {items.length===0 && <li className="px-3 py-4 text-sm text-(--muted)">No matches.</li>}
              {items.map((it,i)=>(
                <li key={it.kind+it.id}>
                  <button type="button" onMouseEnter={()=>setPaletteIdx(i)} onClick={()=>{it.run();setPaletteOpen(false)}}
                    className={`flex min-h-12 w-full items-center gap-3 rounded-[20px] px-3 py-2 text-left text-sm sm:min-h-0 transition ${i===paletteIdx?'bg-(--accent)/12':''}`}>
                    <span className="rounded-full bg-(--chip) px-2 py-0.5 text-[10px] font-bold tracking-wide uppercase">{it.kind}</span>
                    <span className="min-w-0 flex-1 truncate font-semibold">{it.title}</span>
                    <span className="text-xs text-(--muted) capitalize">{it.sub}</span>
                  </button>
                </li>
              ))}
            </ul>
            <p className="hidden border-t border-(--border) px-5 py-2 text-[11px] text-(--muted) sm:block">↑↓ navigate · Enter jump · Esc close</p>
          </div>
        </div>) })()}
      {tourStep !== null && (() => {
        const steps = [
          { title: 'The board', body: 'Pending, accepted and completed requests, live. Hover a card to preview its road route — no zoom, promise.' },
          { title: 'The live map', body: 'Couriers move along real Cairo roads: to pickup, then to destination. Click anyone to see their shipment.' },
          { title: 'Notifications', body: 'The bell collects new, assigned, picked-up, delivered and stale-courier events as they happen.' },
          { title: 'Details & actions', body: 'Click a request for its timeline. Admins can assign the nearest courier or cancel; viewers watch read-only. Press Ctrl+K anytime to jump anywhere.' },
        ]
        const step = steps[tourStep]
        return (
        <div className="fixed inset-x-0 bottom-[calc(var(--tabbar-h)+var(--safe-b)+12px)] z-[750] flex justify-center px-3 sm:px-4 md:bottom-8" role="dialog" aria-label="Guided tour">
          <div className="glass pop-in w-full max-w-md rounded-[28px] p-5 shadow-(--shadow-float)">
            <p className="text-[11px] font-bold tracking-[.16em] text-(--accent) uppercase">Tour {tourStep+1} / {steps.length}</p>
            <h2 className="mt-1 text-[20px] leading-6 font-extrabold tracking-[-0.02em]">{step.title}</h2>
            <p className="mt-1 text-sm leading-relaxed text-(--muted)">{step.body}</p>
            <div className="mt-4 flex items-center gap-2">
              <button type="button" onClick={endTour} className="min-h-11 rounded-full bg-(--secondary) px-4 py-2 text-[13px] font-semibold md:min-h-9 transition hover:opacity-80 active:scale-95 focus-visible:outline-2 focus-visible:outline-(--accent)">Skip tour</button>
              <span className="ml-auto flex gap-2" aria-hidden>{steps.map((_,i)=>(<span key={i} className={`h-2 rounded-full transition-all ${i===tourStep?'w-6 bg-(--accent)':'w-2 bg-(--border)'}`} />))}</span>
              <button type="button" onClick={()=> tourStep===steps.length-1 ? endTour() : setTourStep(tourStep+1)}
                className="btn-primary min-h-11 rounded-full px-5 py-2 text-[13px] font-semibold md:min-h-9 text-white transition active:scale-95 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--accent)">
                {tourStep===steps.length-1 ? 'Done' : 'Next'}
              </button>
            </div>
          </div>
        </div>) })()}
      <div className="pointer-events-none fixed top-[calc(var(--safe-t)+68px)] left-1/2 z-[700] flex w-max max-w-[94vw] -translate-x-1/2 flex-col items-center gap-2 md:top-auto md:bottom-5" role="status" aria-live="polite">
        {toasts.map((t) => (
          <p key={t.id} className={`toast-in flex items-center gap-2 rounded-full px-4 py-2 text-sm font-semibold text-white shadow-[0_14px_36px_rgba(10,14,24,.35)] ${t.ok ? 'bg-[#14161c]/95' : 'bg-red-600'}`}>
            <span className={`h-2 w-2 rounded-full ${t.ok ? 'bg-emerald-400' : 'bg-white'}`} aria-hidden />{t.text}
          </p>
        ))}
      </div>
      <dialog ref={helpDialog} aria-label="Keyboard shortcuts"
        className="m-auto w-[min(92vw,380px)] rounded-[28px] bg-(--card) p-6 text-(--text) shadow-2xl">
        <div className="flex items-center justify-between">
          <h2 className="text-[20px] leading-6 font-extrabold tracking-[-0.02em]">Keyboard shortcuts</h2>
          <button type="button" aria-label="Close shortcuts" onClick={() => helpDialog.current?.close()} className="flex h-11 w-11 items-center justify-center rounded-full text-(--muted) hover:bg-(--chip) focus-visible:outline-2 focus-visible:outline-(--accent) md:h-9 md:w-9"><X size={16} /></button>
        </div>
        <dl className="mt-4 flex flex-col gap-3 text-sm">
          {[['Ctrl / Cmd + K', 'Command palette: search requests + providers'], ['Esc', 'Exit presentation / close panels'], ['↑ / ↓', 'Move through the board'], ['Enter', 'Open highlighted request'], ['?', 'This shortcuts help']].map(([k, v]) => (
            <div key={k} className="flex items-center justify-between gap-4">
              <dt><kbd className="rounded-full bg-(--chip) px-2 py-1 font-mono text-xs font-semibold">{k}</kbd></dt>
              <dd className="text-(--muted)">{v}</dd>
            </div>
          ))}
        </dl>
      </dialog>
      <dialog ref={dialog} aria-label="Confirm cancellation"
        className="m-auto w-[min(92vw,380px)] rounded-[28px] bg-(--card) p-6 text-(--text) shadow-2xl">
        <p className="font-semibold">Cancel {selected?.id}?</p>
        <p className="mt-1 text-sm text-(--muted)">This cannot be undone.</p>
        <div className="mt-5 flex gap-2">
          <button type="button" onClick={() => dialog.current?.close()}
            className="min-h-12 flex-1 rounded-full bg-(--secondary) py-2 text-sm font-semibold focus-visible:outline-2 focus-visible:outline-(--accent)">Keep request</button>
          <button type="button" disabled={cancel.isPending || selected?.status !== 'pending'}
            onClick={() => selected && cancel.mutate(selected.id)}
            className="min-h-12 flex-1 rounded-full bg-red-600 py-2 text-sm font-semibold text-white transition hover:bg-red-700 disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-red-600">
            {cancel.isPending ? 'Cancelling…' : 'Yes, cancel'}
          </button>
        </div>
      </dialog>
    </div>
  )
}
