'use client'
import { X } from 'lucide-react'
import { type Dispatch, type RefObject, type SetStateAction } from 'react'
import { type Provider, type ServiceRequest } from '@/shared/types'
import type { MutationLike, Toast } from './shared'

type Props = {
  paletteOpen: boolean; setPaletteOpen: Dispatch<SetStateAction<boolean>>
  paletteQ: string; setPaletteQ: Dispatch<SetStateAction<string>>
  paletteIdx: number; setPaletteIdx: Dispatch<SetStateAction<number>>
  paletteRequests: ServiceRequest[]; paletteProviders: Provider[]
  pickRequest: (r: ServiceRequest) => void; pickProvider: (p: Provider) => void
  tourStep: number | null; setTourStep: Dispatch<SetStateAction<number | null>>
  endTour: () => void; toasts: Toast[]
  helpDialog: RefObject<HTMLDialogElement | null>
  dialog: RefObject<HTMLDialogElement | null>
  selected: ServiceRequest | null; cancel: MutationLike
}

export function Overlays({ paletteOpen, setPaletteOpen, paletteQ, setPaletteQ, paletteIdx, setPaletteIdx, paletteRequests, paletteProviders, pickRequest, pickProvider, tourStep, setTourStep, endTour, toasts, helpDialog, dialog, selected, cancel }: Props) {
  const boardRows = paletteRequests
  const providers = { data: { data: paletteProviders } }
  return (<>
    {paletteOpen && (() => {
      const q = paletteQ.toLowerCase()
      const reqs = boardRows.filter(r=>!q||`${r.id} ${r.customerName} ${r.status} ${r.provider?.name ?? ''}`.toLowerCase().includes(q)).slice(0,6)
      const provs = (providers.data?.data??[]).filter(p=>!q||`${p.id} ${p.name} ${p.status} ${p.phase} ${p.activeRequestId ?? ''} ${(p.batchRequestIds ?? []).join(' ')}`.toLowerCase().includes(q)).slice(0,6)
      const items = [...reqs.map(r=>({kind:'request' as const, id:r.id, title:`${r.id} · ${r.customerName}`, sub:r.status, run:()=>pickRequest(r)})),
                     ...provs.map(p=>({kind:'provider' as const, id:p.id, title:p.name, sub:`${p.phase} · ${p.id}`, run:()=>pickProvider(p)}))]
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
  </>)
}
