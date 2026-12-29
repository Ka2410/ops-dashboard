'use client'
import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import type { Coords, Provider, RequestStatus } from '@/shared/types'

export const STATUS_STYLE: Record<RequestStatus, { dot: string; bg: string; text: string }> = {
  pending: { dot: '#d99a00', bg: 'rgba(245,197,66,.28)', text: '#8a5d00' },
  accepted: { dot: '#2f6bff', bg: 'rgba(125,184,255,.30)', text: '#1d4fd0' },
  completed: { dot: '#22a06b', bg: 'rgba(134,239,172,.38)', text: '#14713f' },
  cancelled: { dot: '#e5484d', bg: 'rgba(252,165,165,.36)', text: '#b42318' },
}
export function StatusBadge({ status }: { status: RequestStatus }) {
  const s = STATUS_STYLE[status]
  return (
    <span className={`status-badge status-${status} inline-flex items-center gap-2 rounded-full px-3 py-1 text-xs font-bold capitalize shadow-[inset_0_0_0_1px_rgba(255,255,255,.35)]`}
      style={{ background: s.bg, color: s.text }}>
      <span className="h-1.5 w-1.5 rounded-full" style={{ background: s.dot }} />{status}
    </span>
  )
}
export function ProviderBadge({ status, stale, phase }: { status: Provider['status']; stale?: boolean; phase?: Provider['phase'] }) {
  const map = {
    available: { dot: '#22a06b', bg: 'rgba(134,239,172,.38)', text: '#14713f' },
    busy: { dot: '#2f6bff', bg: 'rgba(125,184,255,.30)', text: '#1d4fd0' },
    offline: { dot: '#8a8f98', bg: 'rgba(203,213,225,.45)', text: '#55606e' },
  }[status]
  return (
    <span className="inline-flex items-center gap-2 rounded-full px-3 py-1 text-xs font-bold capitalize shadow-[inset_0_0_0_1px_rgba(255,255,255,.35)]"
      style={{ background: map.bg, color: map.text }}>
      <span className="h-1.5 w-1.5 rounded-full" style={{ background: map.dot }} />
      {stale || phase === 'offline' ? 'Stale / offline' : phase === 'to-pickup' ? 'To pickup' : phase === 'delivering' ? 'Delivering' : status}
    </span>
  )
}
export const coords = (c: Coords) => `${c.lat.toFixed(3)}, ${c.lng.toFixed(3)}`
export const fmtDate = (v: string | null) =>
  v ? new Date(v).toLocaleString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '—'
export const fmtDay = (v: string) =>
  new Date(v).toLocaleDateString('en-GB', { day: '2-digit', month: 'short' })
export function distanceKm(a: Coords, b: Coords) {
  const R = 6371, dLat = (b.lat - a.lat) * Math.PI / 180, dLng = (b.lng - a.lng) * Math.PI / 180
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * Math.PI / 180) * Math.cos(b.lat * Math.PI / 180) * Math.sin(dLng / 2) ** 2
  return (2 * R * Math.asin(Math.sqrt(h))).toFixed(1)
}
export function distanceMeters(a: Coords, b: Coords) {
  return Math.round(Number(distanceKm(a, b)) * 1000)
}
export function formatDistance(m: number) {
  return m < 1000 ? `${m} m` : `${(m / 1000).toFixed(1)} km`
}
export function waitingLabel(createdAt: string, now: number) {
  const mins = Math.max(0, Math.round((now - Date.parse(createdAt)) / 60000))
  if (mins < 60) return `${mins} min`
  const h = Math.floor(mins / 60)
  return h < 24 ? `${h}h ${mins % 60}m` : `${Math.floor(h / 24)}d ${h % 24}h`
}
export function useNow(intervalMs = 30000) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), intervalMs); return () => clearInterval(t) }, [intervalMs])
  return now
}
export const initials = (name: string) => name.split(' ').map((w) => w[0]).slice(0, 2).join('').toUpperCase()

// Distinct local gradient avatars per provider (no external photos).
export const PROVIDER_GRADIENTS = [
  'linear-gradient(135deg,#f59e0b,#ef4444)', 'linear-gradient(135deg,#06b6d4,#3b82f6)',
  'linear-gradient(135deg,#a855f7,#ec4899)', 'linear-gradient(135deg,#22c55e,#14b8a6)',
  'linear-gradient(135deg,#f97316,#facc15)', 'linear-gradient(135deg,#6366f1,#06b6d4)',
  'linear-gradient(135deg,#ec4899,#f43f5e)', 'linear-gradient(135deg,#84cc16,#22c55e)',
  'linear-gradient(135deg,#0ea5e9,#6366f1)', 'linear-gradient(135deg,#78716c,#a8a29e)',
]
export function providerGradient(id: string) {
  const n = Number(id.replace(/\D/g, '')) || 1
  return PROVIDER_GRADIENTS[(n - 1) % PROVIDER_GRADIENTS.length]
}
export function ProviderAvatar({ id, name, size = 40 }: { id: string; name: string; size?: number }) {
  return (
    <span aria-hidden className="flex shrink-0 items-center justify-center rounded-full font-bold text-white shadow-[inset_0_1px_0_rgba(255,255,255,.35),0_4px_10px_rgba(16,24,40,.18)]"
      style={{ width: size, height: size, background: providerGradient(id), fontSize: size * 0.32 }}>
      {initials(name)}
    </span>
  )
}
export function ReadOnlyPill() {
  return (
    <span className="inline-flex items-center gap-2 rounded-full bg-[rgba(247,209,84,.38)] px-3 py-1 text-xs font-bold text-[#7a5b00]"
      title="Read-only viewer: you can view everything, but only an operations admin can cancel a pending request">
      <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7Z" /><circle cx="12" cy="12" r="3" /></svg>
      Read-only
    </span>
  )
}
export const prefersReducedMotion = () =>
  typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches

const subscribeTheme = (cb: () => void) => {
  addEventListener('opsboard-theme', cb)
  return () => removeEventListener('opsboard-theme', cb)
}
export function ThemeToggle({ className = 'h-9 w-9 rounded-full border border-(--border) bg-(--card) text-(--muted) hover:text-(--text)' }: { className?: string }) {
  const dark = useSyncExternalStore(subscribeTheme,
    () => document.documentElement.dataset.theme === 'dark', () => false)
  const toggle = () => {
    const next = dark ? 'light' : 'dark'
    document.documentElement.classList.add('theme-switching')
    document.documentElement.dataset.theme = next
    setTimeout(() => document.documentElement.classList.remove('theme-switching'), 400)
    try { localStorage.setItem('opsboard-theme', next) } catch { /* private mode */ }
    dispatchEvent(new Event('opsboard-theme'))
  }
  return (
    <button type="button" onClick={toggle} aria-label={dark ? 'Switch to light theme' : 'Switch to dark theme'}
      aria-pressed={dark}
      className={`inline-flex items-center justify-center transition focus-visible:outline-2 focus-visible:outline-(--accent) ${className}`}>
      {dark ? (
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><circle cx="12" cy="12" r="4" /><path d="M12 2v2m0 16v2M4.9 4.9l1.4 1.4m11.4 11.4 1.4 1.4M2 12h2m16 0h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" /></svg>
      ) : (
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M21 12.8A9 9 0 1 1 11.2 3 7 7 0 0 0 21 12.8Z" /></svg>
      )}
    </button>
  )
}

export function relativeTime(iso: string, now: number) {
  const s = Math.max(0, Math.round((now - Date.parse(iso)) / 1000))
  if (s < 10) return 'just now'
  if (s < 60) return `${s}s ago`
  const m = Math.round(s / 60)
  if (m < 60) return `${m} min ago`
  const h = Math.round(m / 60)
  if (h < 24) return `${h}h ago`
  return `${Math.round(h / 24)}d ago`
}
export function CountUp({ value, decimals = 0 }: { value: number | undefined; decimals?: number }) {
  const [display, setDisplay] = useState(value ?? 0)
  const [breathe, setBreathe] = useState(0)
  const prev = useRef(value ?? 0)
  useEffect(() => {
    if (value === undefined) return
    const from = prev.current, to = value
    if (from === to) return
    setBreathe((b) => b + 1)
    if (prefersReducedMotion()) { prev.current = to; const id = requestAnimationFrame(() => setDisplay(to)); return () => cancelAnimationFrame(id) }
    const start = performance.now(), dur = 700
    let raf = 0
    const tick = (t: number) => {
      const k = Math.min(1, (t - start) / dur)
      const eased = 1 - Math.pow(1 - k, 3)
      setDisplay(from + (to - from) * eased)
      if (k < 1) raf = requestAnimationFrame(tick); else prev.current = to
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [value])
  return <span key={breathe} className={`breathing ${breathe ? 'number-breathe' : ''}`}>{value === undefined ? '…' : display.toFixed(decimals)}</span>
}
