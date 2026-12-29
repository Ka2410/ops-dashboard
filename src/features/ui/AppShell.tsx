'use client'
import { useQuery } from '@tanstack/react-query'
import { Bell, Eye, LayoutGrid, List, LogOut, MapPin, Route, ShieldCheck, Users } from 'lucide-react'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { api } from '@/lib/api'
import { useLiveState } from '@/features/live/LiveProvider'
import { ThemeToggle, initials } from './shared'
import type { RequestStatus, Role } from '@/shared/types'

const NAV = [
  { href: '/', label: 'Request Board', match: (p: string) => p === '/' || p.startsWith('/requests'),
    icon: <LayoutGrid size={19} aria-hidden /> },
  { href: '/map', label: 'Tracking', match: (p: string) => p === '/map',
    icon: <MapPin size={19} aria-hidden /> },
  { href: '/#table', label: 'All Requests', match: () => false,
    icon: <List size={19} aria-hidden /> },
  { href: '/map', label: 'Providers', match: () => false,
    icon: <Users size={19} aria-hidden /> },
]

const itemCls = (active: boolean) =>
  `group relative flex h-11 w-11 shrink-0 items-center justify-center rounded-[15px] transition duration-300 hover:scale-105 active:scale-95 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--accent) ${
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
 * logo alone top, nav capsule, bell/settings capsule, avatar alone bottom,
 * each its own inverted glass piece with gaps. Mobile: bottom floating row.
 */
export function AppShell({ user, children }: { user: { email: string; role: Role }; children: React.ReactNode }) {
  const pathname = usePathname()
  const live = useLiveState()
  const counts = useQuery({
    queryKey: ['requests', 'summary'],
    queryFn: () => api<{ data: Record<RequestStatus, number> }>('/api/requests/summary'),
  })
  const pending = counts.data?.data.pending ?? 0
  const liveColor = live === 'live' ? '#22a06b' : live === 'offline' ? '#e5484d' : '#f5b301'
  const displayName = user.email.split('@')[0].replace(/[._-]/g, ' ')
    .replace(/\b\w/g, (c) => c.toUpperCase())
  const roleLabel = user.role === 'admin' ? 'Operations Admin' : 'Read-only Viewer'

  const signOut = async () => {
    const res = await fetch('/api/auth/logout', { method: 'POST' }).catch(() => null)
    if (res?.ok) location.assign('/login')
    else window.alert('Sign out failed. Try again.')
  }

  const cluster = 'capsule pointer-events-auto flex items-center gap-1 rounded-[26px] p-1.5 lg:flex-col lg:p-2'

  return (
    <div className="warm-panel min-h-dvh">
      <nav aria-label="Main"
        className="pointer-events-none fixed bottom-3 left-1/2 z-40 flex max-w-[97vw] -translate-x-1/2 items-center gap-2.5 lg:top-4 lg:bottom-4 lg:left-4 lg:max-h-none lg:-translate-x-0 lg:flex-col lg:justify-between lg:gap-3">
        {/* Logo alone */}
        <div className={`${cluster} pop-in hidden lg:flex`}>
          <Link href="/" aria-label="OpsBoard home" title="OpsBoard"
            className="logo-gradient flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-white transition duration-300 hover:scale-105 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--accent)">
            <Route size={19} strokeWidth={2.4} aria-hidden />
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
          <Link href="/?status=pending" aria-label={`Pending requests, ${pending} waiting`} title="Pending requests"
            className={itemCls(false)}>
            <Bell size={19} aria-hidden />
            {pending > 0 && (
              <span className="absolute -top-1 -right-1 flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-red-500 px-1 text-[10px] font-bold text-white ring-2 ring-(--float-solid)"
                aria-hidden>{pending}</span>
            )}
            <Tip label={`${pending} pending`} />
          </Link>
          <span className="group relative hidden h-11 w-11 shrink-0 items-center justify-center lg:flex" role="status"
            aria-label={`Live connection ${live}`} title={`Live: ${live}`}>
            <span className="relative flex h-2.5 w-2.5">
              <span className="absolute inline-flex h-full w-full animate-ping rounded-full opacity-60" style={{ background: liveColor }} />
              <span className="relative inline-flex h-2.5 w-2.5 rounded-full" style={{ background: liveColor }} />
            </span>
            <Tip label={live === 'live' ? 'Live updates on' : `Connection: ${live}`} />
          </span>
          <span className="group relative shrink-0" title="Toggle theme">
            <ThemeToggle className="h-11 w-11 rounded-[15px] text-(--float-muted) hover:bg-(--float-chip) hover:text-(--float-text)" />
            <Tip label="Theme" />
          </span>
          <button type="button" onClick={signOut} aria-label="Sign out" title="Sign out" className={`${itemCls(false)} hidden lg:flex`}>
            <LogOut size={18} aria-hidden />
            <Tip label="Sign out" />
          </button>
        </div>

        {/* Avatar alone */}
        <div className={`${cluster} pop-in`} style={{ animationDelay: '180ms' }}>
          <span className="group relative shrink-0" title={`${displayName} — ${roleLabel}`}
            aria-label={`Signed in as ${displayName}, ${roleLabel}`}>
            <span aria-hidden
              className="flex h-11 w-11 items-center justify-center rounded-full bg-gradient-to-br from-amber-300 via-orange-400 to-rose-400 text-[13px] font-bold text-white shadow-[0_6px_16px_rgba(249,115,22,.35)] ring-2 ring-white/50">
              {initials(displayName)}
            </span>
            <span aria-hidden
              className={`absolute -right-1 -bottom-1 flex h-[18px] w-[18px] items-center justify-center rounded-full text-white ring-2 ring-(--float-solid) ${
                user.role === 'admin' ? 'bg-(--accent)' : 'bg-amber-500'}`}>
              {user.role === 'admin' ? <ShieldCheck size={11} /> : <Eye size={11} />}
            </span>
            <Tip label={`${displayName} · ${roleLabel}`} />
          </span>
        </div>
      </nav>

      <main className="relative z-10 min-w-0 pb-24 lg:pb-0 lg:pl-[104px]">{children}</main>
    </div>
  )
}
