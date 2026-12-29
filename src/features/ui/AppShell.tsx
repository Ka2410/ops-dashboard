'use client'
import { Bell, Eye, LayoutGrid, List, LogOut, ScrollText, ShieldCheck, Users, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { useLiveState, useNotifications } from '@/features/live/LiveProvider'
import { ThemeToggle } from './shared'
import { LogoMark, UserAvatar } from './Logo'
import type { Role } from '@/shared/types'

const NAV = [
  { href: '/', label: 'Board', match: (p: string) => p === '/',
    icon: <LayoutGrid size={20} aria-hidden /> },
  { href: '/map', label: 'Providers', match: (p: string) => p === '/map',
    icon: <Users size={20} aria-hidden /> },
  { href: '/requests', label: 'All Requests', match: (p: string) => p.startsWith('/requests'),
    icon: <List size={20} aria-hidden /> },
  { href: '/audit', label: 'Audit Log', match: (p: string) => p === '/audit',
    icon: <ScrollText size={20} aria-hidden /> },
]

const itemCls = (active: boolean) =>
  `group relative flex h-11 w-11 shrink-0 items-center justify-center rounded-full transition duration-300 hover:scale-105 active:scale-95 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--accent) ${
    active
      ? 'nav-active bg-sky-300 text-sky-800 shadow-[inset_0_1px_0_rgba(255,255,255,.8),0_6px_16px_rgba(56,150,255,.35)]'
      : 'text-(--float-muted) hover:bg-(--float-chip) hover:text-(--float-text)'
  }`

function Tip({ label }: { label: string }) {
  return (
    <span aria-hidden className="capsule pointer-events-none absolute left-full z-50 ml-3 hidden rounded-full px-3 py-1.5 text-xs font-semibold whitespace-nowrap opacity-0 transition duration-200 group-hover:opacity-100 group-focus-visible:opacity-100 lg:block">
      {label}
    </span>
  )
}

/**
 * Apple-style separated floating clusters (no sidebar, no single bar):
 * logo alone top, nav capsule, bell/theme capsule, avatar alone bottom,
 * each its own inverted glass piece with gaps. Mobile: bottom floating row.
 */
export function AppShell({ user, children }: { user: { email: string; role: Role }; children: React.ReactNode }) {
  const pathname = usePathname()
  const live = useLiveState()
  const { items: notifications, unread, markAllRead } = useNotifications()
  const [bellOpen, setBellOpen] = useState(false)
  const [backLive, setBackLive] = useState(false)
  const prevLive = useRef(live)
  useEffect(() => {
    if (prevLive.current !== 'live' && live === 'live' && prevLive.current !== 'connecting') {
      setBackLive(true); const t=setTimeout(()=>setBackLive(false),3000); prevLive.current=live; return ()=>clearTimeout(t)
    }
    prevLive.current = live
  }, [live])
  const bellRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!bellOpen) return
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setBellOpen(false) }
    const onClick = (e: MouseEvent) => { if (!bellRef.current?.contains(e.target as Node)) setBellOpen(false) }
    addEventListener('keydown', onKey); addEventListener('mousedown', onClick)
    return () => { removeEventListener('keydown', onKey); removeEventListener('mousedown', onClick) }
  }, [bellOpen])
  const liveColor = live === 'live' ? '#22a06b' : live === 'offline' ? '#e5484d' : '#f5b301'
  const displayName = user.email.split('@')[0].replace(/[._-]/g, ' ')
    .replace(/\b\w/g, (c) => c.toUpperCase())
  const roleLabel = user.role === 'admin' ? 'Operations Admin' : 'Read-only Viewer'

  const signOut = async () => {
    const res = await fetch('/api/auth/logout', { method: 'POST' }).catch(() => null)
    if (res?.ok) location.assign('/login')
    else window.alert('Sign out failed. Try again.')
  }

  const cluster = 'capsule pointer-events-auto flex items-center gap-1 rounded-[28px] p-2 lg:flex-col lg:p-2'

  return (
    <div className="warm-panel min-h-dvh">
      <nav aria-label="Main"
        className="pointer-events-none fixed bottom-3 left-1/2 z-40 flex max-w-[97vw] -translate-x-1/2 items-center gap-2 lg:top-4 lg:bottom-4 lg:left-4 lg:max-h-none lg:-translate-x-0 lg:flex-col lg:justify-between lg:gap-3">
        {/* Logo engraved directly on the background — no capsule, no button border */}
        <div className="pop-in pointer-events-auto hidden lg:flex lg:justify-center">
          <Link href="/" aria-label="OpsBoard home" title="OpsBoard"
            className="engraved group relative flex h-12 w-12 shrink-0 items-center justify-center rounded-full text-(--text) transition duration-300 hover:scale-[1.06] active:scale-95 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--accent)">
            <LogoMark size={40} engraved />
            <Tip label="OpsBoard" />
          </Link>
        </div>

        {/* Nav capsule */}
        <div className={`${cluster} pop-in`} style={{ animationDelay: '60ms' }}>
          {NAV.map((item) => {
            const active = item.match(pathname)
            return (
              <Link key={item.label} href={item.href} aria-label={item.label} title={item.label}
                aria-current={active ? 'page' : undefined} className={itemCls(active)}>
                {item.icon}
                <Tip label={item.label} />
              </Link>
            )
          })}
        </div>

        {/* Bell / live / theme / sign-out capsule */}
        <div className={`${cluster} pop-in`} style={{ animationDelay: '120ms' }}>
          <div ref={bellRef} data-tour="bell" className="relative">
            <button type="button" aria-label={unread ? `Notifications, ${unread} unread` : 'Notifications'} aria-expanded={bellOpen}
              onClick={() => { setBellOpen((v) => !v); if (!bellOpen) markAllRead() }}
              className={itemCls(bellOpen)}>
              <Bell size={20} aria-hidden />
              {unread > 0 && (
                <span className="absolute -top-1 -right-1 flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-red-500 px-1 text-[10px] font-bold text-white ring-2 ring-(--float-solid)" aria-hidden>{unread}</span>
              )}
              <Tip label="Notifications" />
            </button>
            {bellOpen && (
              <div role="dialog" aria-label="Notifications" className="glass pop-in absolute bottom-full left-1/2 z-50 mb-3 w-[min(84vw,320px)] -translate-x-1/2 rounded-[28px] p-4 text-(--text) shadow-(--shadow-float) lg:top-0 lg:bottom-auto lg:left-full lg:mb-0 lg:ml-4 lg:translate-x-0">
                <div className="flex items-center justify-between">
                  <h2 className="text-[16px] leading-5 font-bold tracking-[-0.01em]">Notifications</h2>
                  <button type="button" aria-label="Close notifications" onClick={() => setBellOpen(false)} className="rounded-full p-2 text-(--muted) hover:bg-(--chip) hover:text-(--text) focus-visible:outline-2 focus-visible:outline-(--accent)"><X size={16} /></button>
                </div>
                {notifications.length === 0 ? (
                  <p className="mt-3 text-sm text-(--muted)">No live events yet. New, completed, assigned and stale-provider events will appear here.</p>
                ) : (
                  <ul className="nice-scroll mt-3 flex max-h-[320px] flex-col gap-1 overflow-y-auto">
                    {notifications.map((n) => (
                      <li key={n.id} className="flex items-start gap-2 rounded-[20px] px-2 py-2 text-sm hover:bg-(--chip)/70">
                        <span aria-hidden className="mt-2 h-2 w-2 shrink-0 rounded-full" style={{ background: { new: '#f5b301', completed: '#22a06b', cancelled: '#e5484d', assigned: '#2f6bff', 'picked-up': '#7c5cff', stale: '#9aa0aa', recovered: '#22a06b', anomaly: '#e5484d' }[n.kind] }} />
                        <span className="min-w-0 flex-1 font-medium">{n.text}
                          <span className="block text-[11px] font-normal text-(--muted)">{new Date(n.at).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', second: '2-digit' })}</span>
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}
          </div>
          <span className="group relative hidden h-11 w-11 shrink-0 items-center justify-center lg:flex" role="status"
            aria-label={`Live connection ${live}`} title={`Live: ${live}`}>
            <span className="relative flex h-2.5 w-2.5">
              <span className="absolute inline-flex h-full w-full animate-ping rounded-full opacity-60" style={{ background: liveColor }} />
              <span className="relative inline-flex h-2.5 w-2.5 rounded-full" style={{ background: liveColor }} />
            </span>
            <Tip label={live === 'live' ? 'Live updates on' : `Connection: ${live}`} />
          </span>
          <span className="group relative shrink-0" title="Toggle theme">
            <ThemeToggle className="h-11 w-11 rounded-full text-(--float-muted) hover:bg-(--float-chip) hover:text-(--float-text)" />
            <Tip label="Theme" />
          </span>
          <button type="button" onClick={signOut} aria-label="Sign out" title="Sign out" className={`${itemCls(false)} hidden lg:flex`}>
            <LogOut size={20} aria-hidden />
            <Tip label="Sign out" />
          </button>
        </div>

        {/* Avatar alone — portrait-style, distinct per role, no capsule */}
        <div className="pop-in pointer-events-auto flex justify-center" style={{ animationDelay: '180ms' }}>
          <span className="group relative shrink-0" title={`${displayName} — ${roleLabel}`}
            aria-label={`Signed in as ${displayName}, ${roleLabel}`}>
            <UserAvatar role={user.role} size={46} />
            <span aria-hidden
              className={`absolute -right-1 -bottom-1 flex h-[18px] w-[18px] items-center justify-center rounded-full text-white ring-2 ring-(--float-solid) ${
                user.role === 'admin' ? 'bg-(--accent)' : 'bg-amber-500'}`}>
              {user.role === 'admin' ? <ShieldCheck size={12} /> : <Eye size={12} />}
            </span>
            <Tip label={`${displayName} · ${roleLabel}`} />
          </span>
        </div>
      </nav>

      {(live === 'reconnecting' || live === 'offline' || backLive) && (
        <p role="status" className={`capsule toast-in fixed top-4 left-1/2 z-[650] flex -translate-x-1/2 items-center gap-2 rounded-full px-5 py-2 text-[13px] font-semibold whitespace-nowrap ${backLive ? '' : ''}`}>
          <span className={`h-2 w-2 rounded-full ${backLive ? 'live-dot bg-emerald-400' : 'animate-pulse bg-amber-400'}`} aria-hidden />
          {backLive ? 'Back live — data resynced' : live === 'offline' ? 'You are offline — showing last known data' : 'Reconnecting… data stays visible'}
        </p>
      )}
      <main className="relative z-10 min-w-0 pb-24 lg:pb-0 lg:pl-[104px]">{children}</main>
    </div>
  )
}
