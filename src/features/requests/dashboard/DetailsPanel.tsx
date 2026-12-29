'use client'
import { Check, ChevronDown, ChevronUp, Copy, UserPlus, X } from 'lucide-react'
import { type Dispatch, type RefObject, type SetStateAction } from 'react'
import { AssignmentExplanation } from '@/features/copilot/Copilot'
import { CountUp, ProviderAvatar, ProviderBadge, ReadOnlyPill, StatusBadge, coords, distanceKm, fmtDate, relativeTime, waitingLabel } from '@/features/ui/shared'
import { type Provider, type ServiceRequest } from '@/shared/types'
import type { MutationLike } from './shared'

type Props = {
  selected: ServiceRequest | null; liveProvider: Provider | null
  providers: Provider[]; boardRows: ServiceRequest[]; now: number
  isAdmin: boolean; isViewer: boolean
  detailsOpen: boolean; setDetailsOpen: Dispatch<SetStateAction<boolean>>
  copied: boolean; setCopied: Dispatch<SetStateAction<boolean>>
  closing: boolean; detailsEl: RefObject<HTMLDivElement | null>
  dialog: RefObject<HTMLDialogElement | null>
  cancel: MutationLike; assign: MutationLike; reassign: MutationLike
  closeDetails: () => void; closeProvider: () => void
}

export function DetailsPanel({ selected, liveProvider, providers: providerList, boardRows, now, isAdmin, isViewer, detailsOpen, setDetailsOpen, copied, setCopied, closing, detailsEl, dialog, cancel, assign, reassign, closeDetails, closeProvider }: Props) {
  const providers = { data: { data: providerList } }
  return (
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
          <span className="waiting-badge inline-flex items-center gap-2 rounded-full bg-[rgba(247,209,84,.35)] px-3 py-1 text-xs font-bold text-[#7a5b00]">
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
            <div key={label} className="stat-tile rounded-[20px] border border-(--border) bg-(--chip)/70 px-1.5 py-2.5">
              <span className="stat-value block">{value}</span>
              <span className="mt-1 block text-[10px] font-bold tracking-[.08em] text-(--muted) uppercase">{label}</span>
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
              {i < arr.length - 1 && <span className={`timeline-line absolute top-4 left-[5px] h-full w-0.5 rounded-full ${step.done ? 'bg-(--accent)/70' : 'bg-(--border)'}`} aria-hidden />}
              <span className={`relative mt-1 h-3 w-3 shrink-0 rounded-full ring-4 ${step.done ? (step.label==='Cancelled' ? 'bg-red-500 ring-red-500/15' : 'bg-(--accent) ring-(--accent)/15') : 'bg-(--border) ring-transparent'}`} aria-hidden />
              <span className="min-w-0 flex-1">
                <span className={`block text-[13px] font-semibold ${step.done ? '' : 'text-(--muted)'}`}>{step.label}</span>
                <span className="timeline-time block text-[11.5px] font-medium text-(--muted)">{step.at ? `${fmtDate(step.at)} · ${relativeTime(step.at, now)}` : 'Waiting…'}</span>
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
            <div key={label} className="stat-tile rounded-[20px] border border-(--border) bg-(--chip)/70 px-1.5 py-2.5">
              <span className="stat-value block capitalize">{value}</span>
              <span className="mt-1 block text-[10px] font-bold tracking-[.08em] text-(--muted) uppercase">{label}</span>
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
  )
}
