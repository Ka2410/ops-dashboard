'use client'
import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import type { Coords, Provider, RequestStatus } from '@/shared/types'

export const STATUS_STYLE: Record<RequestStatus, { dot: string; bg: string; text: string }> = {
  pending: { dot: 'var(--pending-dot)', bg: 'var(--pending-bg)', text: 'var(--pending-text)' },
  accepted: { dot: 'var(--accepted-dot)', bg: 'var(--accepted-bg)', text: 'var(--accepted-text)' },
  completed: { dot: 'var(--completed-dot)', bg: 'var(--completed-bg)', text: 'var(--completed-text)' },
  cancelled: { dot: 'var(--cancelled-dot)', bg: 'var(--cancelled-bg)', text: 'var(--cancelled-text)' },
}
export function StatusBadge({ status }: { status: RequestStatus }) {
  const s = STATUS_STYLE[status]
  return (
    <span className={`status-badge status-${status} inline-flex items-center gap-2 rounded-full px-3 py-1 text-xs font-bold capitalize shadow-[inset_0_0_0_1px_rgba(255,255,255,.35)]`}
      style={{ background: s.bg, color: s.text }}>
      <span className="h-1.5 w-1.5 rounded-full" style={{ background: s.dot }} />{status[0].toUpperCase() + status.slice(1)}
    </span>
  )
}
export function ProviderBadge({ status, stale, phase }: { status: Provider['status']; stale?: boolean; phase?: Provider['phase'] }) {
  const map = {
    available: { dot: 'var(--completed-dot)', bg: 'var(--completed-bg)', text: 'var(--completed-text)' },
    busy: { dot: 'var(--accepted-dot)', bg: 'var(--accepted-bg)', text: 'var(--accepted-text)' },
    offline: { dot: 'var(--offline-dot)', bg: 'var(--offline-bg)', text: 'var(--offline-text)' },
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
  'linear-gradient(135deg,#9a3412,#7c2d12)', 'linear-gradient(135deg,#075985,#0c4a6e)',
  'linear-gradient(135deg,#6d28d9,#4c1d95)', 'linear-gradient(135deg,#166534,#14532d)',
  'linear-gradient(135deg,#9a3412,#831843)', 'linear-gradient(135deg,#3730a3,#155e75)',
  'linear-gradient(135deg,#9d174d,#881337)', 'linear-gradient(135deg,#3f6212,#365314)',
  'linear-gradient(135deg,#075985,#3730a3)', 'linear-gradient(135deg,#44403c,#292524)',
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
    <span className="inline-flex items-center gap-2 rounded-full tone-pending px-3 py-1 text-xs font-bold"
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
    // Cookie mirror: the root layout renders data-theme from it server-side,
    // so reloads paint in the saved theme with no flash in dev or prod.
    document.cookie = `opsboard-theme=${next}; path=/; max-age=${60 * 60 * 24 * 365}; SameSite=Lax`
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
  const [display, setDisplay] = useState(0)
  const first = useRef(true)
  useEffect(() => {
    if (value === undefined) return
    if (!first.current || prefersReducedMotion()) { first.current = false; setDisplay(value); return }
    first.current = false
    const start = performance.now(), dur = 280
    let raf = 0
    const tick = (t: number) => {
      const k = Math.min(1, (t - start) / dur)
      setDisplay(value * (1 - Math.pow(1 - k, 3)))
      if (k < 1) raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [value])
  return <span className="breathing">{value === undefined ? '…' : display.toFixed(decimals)}</span>
}
