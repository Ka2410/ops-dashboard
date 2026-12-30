'use client'
import { Send, Sparkles, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { api } from '@/lib/api'
import type { Role } from '@/shared/types'

type Action = { type: 'assign-nearest' | 'reassign'; requestId: string; label: string }
type Msg = { from: 'user' | 'ai'; text: string; snapshotAt?: string; ai?: boolean; demo?: boolean; action?: Action | null }

const CHIPS = ['What is the riskiest request right now?', 'Who is the nearest available provider?', 'إيه أخطر طلب دلوقتي؟', 'Daily summary']

export function Copilot({ role, open, onClose }: { role: Role; open: boolean; onClose: () => void }) {
  const client = useQueryClient()
  const [msgs, setMsgs] = useState<Msg[]>([])
  const [input, setInput] = useState('')
  const [busy, setBusy] = useState(false)
  const [confirming, setConfirming] = useState<Action | null>(null)
  const [notice, setNotice] = useState('')
  const listRef = useRef<HTMLDivElement>(null)

  useEffect(() => { listRef.current?.scrollTo({ top: listRef.current.scrollHeight, behavior: 'smooth' }) }, [msgs, busy, open])
  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    addEventListener('keydown', onKey)
    return () => removeEventListener('keydown', onKey)
  }, [open, onClose])

  const ask = async (raw: string) => {
    const question = raw.trim()
    if (!question || busy) return
    setInput('')
    setMsgs((m) => [...m, { from: 'user', text: question }])
    setBusy(true)
    try {
      const res = await api<{ data: { answer: string; ai: boolean; demo?: boolean; snapshotAt: string; action: Action | null } }>(
        '/api/copilot', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ question }) })
      setMsgs((m) => [...m, { from: 'ai', text: res.data.answer, ai: res.data.ai, demo: res.data.demo, snapshotAt: res.data.snapshotAt, action: res.data.action }])
    } catch {
      setMsgs((m) => [...m, { from: 'ai', text: 'Could not reach the copilot. The dashboard is unaffected — try again.', ai: false }])
    } finally { setBusy(false) }
  }

  const execute = async (action: Action) => {
    setConfirming(null); setBusy(true); setNotice('')
    try {
      const res = await api<{ data: { status: string; provider?: { name: string } | null } }>(`/api/requests/${action.requestId}/${action.type}`, { method: 'POST' })
      if (res.data.status !== 'accepted' || !res.data.provider)
        throw new Error(`${action.requestId} was not assigned — it is still ${res.data.status}. No courier was free; auto-dispatch assigns it when one finishes.`)
      await api('/api/copilot', { method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ mode: 'action-executed', requestId: action.requestId, actionType: action.type }) }).catch(() => null)
      await client.invalidateQueries({ queryKey: ['requests'] })
      await client.invalidateQueries({ queryKey: ['providers'] })
      await client.invalidateQueries({ queryKey: ['audit'] })
      setNotice(`Done: ${action.requestId} assigned to ${res.data.provider?.name ?? 'courier'}`)
      setMsgs((m) => m.map((x) => x.action === action ? { ...x, action: null } : x))
    } catch (e) {
      setNotice(e instanceof Error ? e.message : 'Action failed')
    } finally { setBusy(false) }
  }

  if (!open) return null
  return (
      <>
        <button type="button" aria-hidden tabIndex={-1} onClick={onClose} className="fixed inset-0 z-[635] bg-black/35 backdrop-blur-[2px] sm:hidden" />
        <section role="dialog" aria-label="Ops Copilot"
          className="glass-panel sheet-in fixed inset-x-0 bottom-0 z-[640] flex h-[78dvh] max-h-[78dvh] sm:h-auto flex-col overflow-hidden rounded-t-[28px] rounded-b-none shadow-(--shadow-float) sm:inset-x-auto sm:right-4 sm:bottom-4 sm:max-h-[86dvh] sm:w-[min(92vw,400px)] sm:rounded-[28px] lg:top-4 lg:right-4 lg:bottom-4 lg:max-h-none">
          <div className="sheet-handle mt-2.5 sm:hidden" aria-hidden /><header className="flex items-center gap-2 px-5 pt-3 pb-2 sm:pt-4">
            <Sparkles size={18} aria-hidden className="text-(--accent)" />
            <h2 className="flex-1 text-[15px] font-extrabold tracking-tight">Ops Copilot</h2>
            <span className="rounded-full bg-(--chip) px-2 py-0.5 text-xs font-bold text-(--muted)">Rule-based · live data</span>
            <button type="button" onClick={onClose} aria-label="Close copilot"
              className="flex h-11 w-11 items-center justify-center rounded-full hover:bg-(--chip) sm:h-11 sm:w-11 focus-visible:outline-2 focus-visible:outline-(--accent)">
              <X size={16} aria-hidden />
            </button>
          </header>
          <div ref={listRef} className="nice-scroll min-h-[120px] flex-1 overflow-y-auto px-4 pb-2" aria-live="polite">
            {msgs.length === 0 && (
              <div className="rounded-[20px] bg-(--chip)/70 px-4 py-3"><p className="text-[13px] leading-relaxed text-(--muted)">
                Ask about requests, providers, SLA or dispatch. Answers are computed from live system data by fixed rules.
                {role === 'viewer' && ' You are read-only: questions only, no actions.'}
              </p></div>
            )}
            {msgs.map((m, i) => (
              <div key={i} className={`mb-2 flex ${m.from === 'user' ? 'justify-end' : 'justify-start'}`}>
                <div className={`max-w-[88%] rounded-[20px] px-3.5 py-2.5 text-[13px] leading-relaxed whitespace-pre-wrap ${
                  m.from === 'user' ? 'btn-primary text-white' : 'bg-(--chip)/80'}`}>
                  {m.text}
                  {m.from === 'ai' && (
                    <span className="mt-1.5 block text-xs font-semibold text-(--muted)">
                      {m.ai ? 'AI answer' : 'Rule-based answer from live data'} · snapshot {m.snapshotAt ? new Date(m.snapshotAt).toLocaleTimeString() : ''}
                    </span>
                  )}
                  {m.from === 'ai' && (() => {
                    const reqId = m.action?.requestId ?? m.text.match(/REQ-[A-Za-z0-9-]+/)?.[0]
                    return reqId ? (
                      <a href={`/?selected=${encodeURIComponent(reqId)}`} onClick={onClose}
                        className="mt-2 mr-2 inline-flex min-h-11 items-center rounded-full bg-(--card) px-3.5 py-1.5 text-xs font-bold text-(--accent) transition hover:opacity-85 focus-visible:outline-2 focus-visible:outline-(--accent)">
                        Open {reqId}
                      </a>
                    ) : null
                  })()}
                  {m.action && role === 'admin' && (
                    <button type="button" disabled={busy} onClick={() => setConfirming(m.action!)}
                      className="mt-2 flex min-h-11 items-center rounded-full bg-(--card) px-3.5 py-1.5 text-xs font-bold text-(--accent) shadow-(--shadow-card) transition hover:opacity-85 active:scale-[.98] disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-(--accent)">
                      {m.action.label}
                    </button>
                  )}
                </div>
              </div>
            ))}
            {busy && <p role="status" className="px-1 py-1 text-xs text-(--muted)">Thinking from live data…</p>}
            {notice && <p role="status" className="px-1 py-1 text-xs font-semibold text-(--accent)">{notice}</p>}
            {confirming && (
              <div role="alertdialog" aria-label="Confirm action" className="mb-2 rounded-[20px] bg-(--chip) p-3.5 text-[13px]">
                <p className="font-semibold">{confirming.label}?</p>
                <p className="mt-0.5 text-xs text-(--muted)">This runs the real operation and is recorded in the audit log.</p>
                <div className="mt-2.5 flex gap-2">
                  <button type="button" onClick={() => execute(confirming)}
                    className="btn-primary min-h-11 flex-1 rounded-full py-2 text-xs font-bold text-white active:scale-[.98] focus-visible:outline-2 focus-visible:outline-(--accent)">Yes, do it</button>
                  <button type="button" onClick={() => setConfirming(null)}
                    className="min-h-11 flex-1 rounded-full bg-(--card) py-2 text-xs font-bold active:scale-[.98] focus-visible:outline-2 focus-visible:outline-(--accent)">Cancel</button>
                </div>
              </div>
            )}
          </div>
          <div className="scroll-fade-x no-scrollbar flex shrink-0 gap-1.5 overflow-x-auto px-4 pr-10 pb-2 sm:flex-wrap sm:overflow-visible sm:pr-4">
            {CHIPS.map((c) => (
              <button key={c} type="button" disabled={busy} onClick={() => ask(c)}
                className="min-h-11 shrink-0 whitespace-nowrap rounded-full bg-(--chip) px-3.5 py-1.5 text-[12px] font-semibold sm:min-h-11 sm:px-3 sm:text-xs transition hover:opacity-80 active:scale-[.98] disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-(--accent)">{c}</button>
            ))}
          </div>
          <form className="flex shrink-0 items-center gap-2 border-t border-(--border) bg-(--panel) px-4 pt-3 pb-[calc(var(--safe-b)+16px)] sm:pb-4" onSubmit={(e) => { e.preventDefault(); ask(input) }}>
            <label className="sr-only" htmlFor="copilot-input">Ask the Ops Copilot</label>
            <input id="copilot-input" value={input} onChange={(e) => setInput(e.target.value)} maxLength={1000}
              placeholder="Ask about operations…" autoComplete="off"
              className="h-11 min-w-0 flex-1 rounded-full border border-transparent bg-(--chip) px-4 text-sm outline-none placeholder:text-(--muted) focus:border-(--accent) focus:bg-(--card) focus:ring-2 focus:ring-(--accent)/45" />
            <button type="submit" disabled={busy || !input.trim()} aria-label="Send question"
              className="btn-primary flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-white transition active:scale-[.98] disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--accent)">
              <Send size={17} aria-hidden />
            </button>
          </form>
        </section>
      </>
  )
}

export function AssignmentExplanation({ requestId, fallback }: { requestId: string; fallback?: string | null }) {
  const [text, setText] = useState<string | null>(null)
  useEffect(() => {
    let live = true
    api<{ data: { answer: string; ai: boolean; demo?: boolean } }>('/api/copilot', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ mode: 'explain', requestId }),
    }).then((r) => { if (live) setText(r.data.answer) }).catch(() => {})
    return () => { live = false }
  }, [requestId])
  if (!text && !fallback) return null
  return (
    <p className="rounded-[20px] bg-(--chip)/70 px-4 py-2">
      <Sparkles size={13} aria-hidden className="mr-1.5 inline text-(--accent)" />
      {text ?? `Why this courier: ${fallback}`}
    </p>
  )
}

export function DailySummary() {
  const q = useQuery({
    queryKey: ['copilot-summary'],
    queryFn: () => api<{ data: { answer: string; ai: boolean; demo?: boolean } }>('/api/copilot', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ mode: 'summary' }),
    }),
    staleTime: 0,
    refetchInterval: 15_000,
  })
  const text = q.data?.data.answer ?? (q.isError ? 'Summary unavailable right now. Operations data above is live.' : '')
  return (
    <div className="mx-4 mb-3 shrink-0 rounded-[20px] border border-(--border) bg-(--card) px-4 py-3 shadow-(--shadow-card)">
      <div className="flex items-center gap-2">
        <Sparkles size={14} aria-hidden className="text-(--accent)" />
        <p className="flex-1 text-xs font-extrabold tracking-tight">Daily summary{q.data?.data.ai ? ' · AI' : ' · rule-based'}</p>
        <button type="button" onClick={() => q.refetch()} disabled={q.isFetching}
          className="flex min-h-11 items-center rounded-full bg-(--card) px-3 py-1 text-xs font-bold md:min-h-11 transition hover:opacity-85 active:scale-[.98] disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-(--accent)">
          {q.isFetching ? 'Refreshing…' : 'Refresh'}
        </button>
      </div>
      <p className="mt-1.5 line-clamp-2 text-[13px] leading-relaxed whitespace-pre-wrap text-(--text)/85 md:line-clamp-none" aria-live="polite">
        {text || <span className="block" role="status" aria-label="Loading summary"><span className="skeleton block h-3.5 w-full rounded-full" /><span className="skeleton mt-2 block h-3.5 w-2/3 rounded-full" /></span>}
      </p>
    </div>
  )
}
