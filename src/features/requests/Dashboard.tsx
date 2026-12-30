'use client'
import { PanelLeftClose, PanelLeftOpen } from 'lucide-react'
import { useRouter, useSearchParams } from 'next/navigation'
import { useEffect, useRef, useState } from 'react'
import { useNotifications } from '@/features/live/LiveProvider'
import { RealMap } from '@/features/providers/RealMap'
import { prefersReducedMotion, useNow } from '@/features/ui/shared'
import { type Provider, type RequestStatus, type ServiceRequest, STATUSES } from '@/shared/types'
import { BoardPanel } from './dashboard/BoardPanel'
import { DetailsPanel } from './dashboard/DetailsPanel'
import { Overlays } from './dashboard/Overlays'
import { RequestsTableView } from './dashboard/RequestsTableView'
import { setParams, type Toast } from './dashboard/shared'
import { useDashboardData } from './dashboard/useDashboardData'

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
  const now = useNow(15000)
  const [selectedId, setSelectedId] = useState<string | null>(() => params.get('selected'))
  const [selectedProvider, setSelectedProvider] = useState<Provider | null>(null)
  const [copied, setCopied] = useState(false)
  const [detailsOpen, setDetailsOpen] = useState(true)
  const [hoveredId, setHoveredId] = useState<string | null>(null)
  const [hoverProvider, setHoverProvider] = useState<Provider | null>(null)
  const [flash, setFlash] = useState<Record<string, number>>({})
  const [toasts, setToasts] = useState<Toast[]>([])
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
  const island = latestEvent && latestEvent.id !== dismissedEvent && (latestEvent.kind === 'anomaly' || latestEvent.kind === 'stale') ? latestEvent.text : null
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

  const { counts, board, list, providers, totalPages, boardRows, selected, liveProvider,
    isAdmin, isViewer, cancel, assign, reassign, exportCsv, retry } =
    useDashboardData({ view, page, query, statusFilter, sorting, listParams, selectedId, setSelectedId, pushToast, dialog, selectedProvider })

  useEffect(() => {
    for (const r of boardRows) {
      const prev = prevStatus.current.get(r.id)
      if (prev && prev !== r.status) {
        setFlash((f) => ({ ...f, [r.id]: Date.now() }))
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

  // Calm details transition: panel width animates in layout, inner card
  // fades/slides in (keyed by selection). No cloned-card FLIP.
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
  const pickRequest = (r: ServiceRequest) => {
    if (view === 'table') { router.push(`/?selected=${encodeURIComponent(r.id)}`); return }
    clearTimeout(closeTimer.current); setClosing(false); setSelectedId(r.id); setSelectedProvider(null); setDetailsOpen(true)
  }
  const pickProvider = (p: Provider) => {
    if (view === 'table') { router.push('/map'); return }
    clearTimeout(closeTimer.current); setClosing(false); setSelectedProvider(p); setSelectedId(null); setDetailsOpen(true)
  }

  return (
    <div className="flex flex-col">
      {view === 'board' && (<section className="relative flex h-[calc(100dvh-var(--safe-t)-60px-var(--tabbar-h)-var(--safe-b))] flex-col overflow-hidden md:h-dvh md:gap-3 md:overflow-hidden md:p-3 lg:h-dvh lg:min-h-[640px] lg:flex-row lg:gap-4 lg:p-4 lg:pl-1" aria-label="Request board and live map">
        {!presenting && <BoardPanel board={board} providersError={providers.isError} boardRows={boardRows}
          isViewer={isViewer} query={query} statusFilter={statusFilter} now={now}
          selectedId={selectedId} hoveredId={hoveredId} setHoveredId={setHoveredId}
          flash={flash} cardEls={cardEls} searchRef={searchRef} timerRef={timer}
          clearFilters={clearFilters} retry={retry} selectRequest={selectRequest}
          dragY={dragY} sheetBase={sheetBase} onSheetDown={onSheetDown}
          onSheetMove={onSheetMove} onSheetUp={onSheetUp} setSheet={setSheet} />}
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
              globalCounts={counts.data ? { available: counts.data.data.availableProviders, busy: counts.data.data.busyProviders, pending: counts.data.data.pending } : undefined}
              detailsOpen={!!(selected || liveProvider) && detailsOpen}
 />
            <button type="button" onClick={() => setPresenting(v=>!v)} aria-label={presenting?'Exit presentation mode':'Presentation mode: map full width'}
              className="capsule absolute right-4 bottom-[152px] z-[600] hidden h-11 w-11 md:flex items-center justify-center rounded-full transition active:scale-[.98] focus-visible:outline-2 focus-visible:outline-(--accent)">
              {presenting ? <PanelLeftOpen size={16} aria-hidden /> : <PanelLeftClose size={16} aria-hidden />}
            </button>
            {providers.isPending && <p role="status" className="capsule absolute top-4 left-4 z-[600] rounded-full px-4 py-1.5 text-xs font-medium text-(--float-muted)">Loading providers…</p>}
            <div aria-live="polite" className={`capsule pointer-events-none absolute top-3 left-1/2 z-[600] flex -translate-x-1/2 md:top-4 items-center gap-2 rounded-full font-semibold whitespace-nowrap transition-opacity duration-200 motion-reduce:transition-none ${
              island ? 'max-w-[86%] px-5 py-3 text-[13px] opacity-100' : 'max-w-[120px] px-4 py-2 text-xs opacity-90'}`}>
              <span className="live-dot h-2 w-2 shrink-0 rounded-full bg-emerald-400" aria-hidden />
              <span className="truncate tabular-nums">{island ?? ''}</span>
            </div>
          </div>
          <DetailsPanel selected={selected} liveProvider={liveProvider}
            providers={providers.data?.data ?? []} boardRows={boardRows} now={now}
            isAdmin={isAdmin} isViewer={isViewer} detailsOpen={detailsOpen}
            setDetailsOpen={setDetailsOpen} copied={copied} setCopied={setCopied}
            closing={closing} detailsEl={detailsEl} dialog={dialog}
            cancel={cancel} assign={assign} reassign={reassign}
            closeDetails={closeDetails} closeProvider={closeProvider} />
        </div>
      </section>)}
      {view === 'table' && <RequestsTableView list={list} counts={counts} isViewer={isViewer}
        query={query} statusFilter={statusFilter} page={page} totalPages={totalPages}
        sorting={sorting} tableSearchRef={tableSearchRef} timerRef={timer}
        helpDialog={helpDialog} clearFilters={clearFilters} retry={retry} exportCsv={exportCsv} />}
      <Overlays paletteOpen={paletteOpen} setPaletteOpen={setPaletteOpen}
        paletteQ={paletteQ} setPaletteQ={setPaletteQ} paletteIdx={paletteIdx}
        setPaletteIdx={setPaletteIdx}
        paletteRequests={view === 'table' ? (list.data?.data ?? []) : boardRows}
        paletteProviders={providers.data?.data ?? []}
        pickRequest={pickRequest} pickProvider={pickProvider}
        tourStep={tourStep} setTourStep={setTourStep} endTour={endTour}
        toasts={toasts} helpDialog={helpDialog} dialog={dialog}
        selected={selected} cancel={cancel} />
    </div>
  )
}
