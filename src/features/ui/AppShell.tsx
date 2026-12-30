'use client'
import { Bell, Eye, LayoutGrid, List, LogOut, ScrollText, ShieldCheck, Sparkles, Users, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { useLiveState, useNotifications } from '@/features/live/LiveProvider'
import { ThemeToggle } from './shared'
import { LogoMark, UserAvatar } from './Logo'
import type { Role } from '@/shared/types'
import { Copilot } from '@/features/copilot/Copilot'
import { performSignOut } from '@/features/auth/SignOut'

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
  `group relative flex h-10 w-10 shrink-0 items-center justify-center rounded-full min-[400px]:h-11 min-[400px]:w-11 transition duration-300 active:scale-[.98] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--accent) ${
    active
      ? 'nav-active bg-sky-300 text-sky-800 shadow-[inset_0_1px_0_rgba(255,255,255,.8),0_6px_16px_rgba(56,150,255,.35)]'
      : 'text-(--float-muted) hover:bg-(--float-chip) hover:text-(--float-text)'
  }`

function Tip({ label }: { label: string }) {
  return (
    <span aria-hidden className="capsule pointer-events-none absolute left-full z-50 ml-3 hidden rounded-full px-3 py-1.5 text-xs font-semibold whitespace-nowrap opacity-0 transition duration-200 group-hover:opacity-100 group-focus-visible:opacity-100 md:block">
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
  const [copilotOpen, setCopilotOpen] = useState(false)
  const [userOpen, setUserOpen] = useState(false)
  const [backLive, setBackLive] = useState(false)
  const prevLive = useRef(live)
  useEffect(() => {
    if (prevLive.current !== 'live' && live === 'live' && prevLive.current !== 'connecting') {
      setBackLive(true); const t=setTimeout(()=>setBackLive(false),3000); prevLive.current=live; return ()=>clearTimeout(t)
    }
    prevLive.current = live
  }, [live])
  const bellRef = useRef<HTMLDivElement>(null)
  const userRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!bellOpen && !userOpen) return
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { setBellOpen(false); setUserOpen(false) } }
    const onClick = (e: MouseEvent) => {
      // Mobile sheets live outside bellRef/userRef: closing on mousedown
      // unmounted the sheet (and its Sign out button) before click fired.
      if ((e.target as HTMLElement).closest('[data-shell-dialog]')) return
      if (!bellRef.current?.contains(e.target as Node)) setBellOpen(false)
      if (!userRef.current?.contains(e.target as Node)) setUserOpen(false)
    }
    addEventListener('keydown', onKey); addEventListener('mousedown', onClick)
    return () => { removeEventListener('keydown', onKey); removeEventListener('mousedown', onClick) }
  }, [bellOpen, userOpen])
  const liveColor = live === 'live' ? '#22a06b' : live === 'offline' ? '#e5484d' : '#f5b301'
  const displayName = user.email.split('@')[0].replace(/[._-]/g, ' ')
    .replace(/\b\w/g, (c) => c.toUpperCase())
  const roleLabel = user.role === 'admin' ? 'Operations Admin' : 'Read-only Viewer'

  const [signOutError, setSignOutError] = useState('')
  const [signingOut, setSigningOut] = useState(false)
  const signOut = async () => {
    if (signingOut) return
    setSigningOut(true); setSignOutError('')
    const error = await performSignOut()
    if (error) { setSignOutError(error); setSigningOut(false) }
  }

  const cluster = 'capsule pointer-events-auto flex items-center gap-1 rounded-[28px] p-1.5 min-[400px]:p-2 md:flex-col'

  return (
    <div className="warm-panel min-h-dvh">
      <nav aria-label="Main"
        className="pointer-events-none fixed bottom-3 left-1/2 z-40 hidden md:flex max-w-[98vw] -translate-x-1/2 items-center gap-1.5 min-[400px]:gap-2 md:top-4 md:bottom-4 md:left-3 md:max-h-none md:-translate-x-0 md:flex-col md:justify-between md:gap-3 xl:left-4">
        {/* Logo engraved directly on the background — no capsule, no button border */}
        <div className="pop-in pointer-events-auto hidden md:flex md:justify-center">
          <Link href="/" aria-label="OpsBoard home" title="OpsBoard"
            className="engraved group relative flex h-12 w-12 shrink-0 items-center justify-center rounded-full text-(--text) transition duration-300 active:scale-[.98] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--accent)">
            <LogoMark size={40} engraved />
            <Tip label="OpsBoard" />
          </Link>
        </div>

        {/* Nav capsule */}
        <div className={`${cluster} pop-in`} style={{ animationDelay: '60ms' }}>
          {NAV.filter((item) => item.href !== '/audit' || user.role === 'admin').map((item) => {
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

        {/* Bell / copilot / live / theme / sign-out capsule */}
        <div className={`${cluster} pop-in`} style={{ animationDelay: '120ms' }}>
          <div ref={bellRef} data-tour="bell" className="relative">
            <button type="button" aria-label={unread ? `Notifications, ${unread} unread` : 'Notifications'} aria-expanded={bellOpen}
              onClick={() => { setBellOpen((v) => !v); if (!bellOpen) markAllRead() }}
              className={itemCls(bellOpen)}>
              <Bell size={20} aria-hidden />
              {unread > 0 && (
                <span className="absolute -top-1 -right-1 flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-red-500 px-1 text-xs font-bold text-white ring-2 ring-(--float-solid)" aria-hidden>{unread}</span>
              )}
              <Tip label="Notifications" />
            </button>
            {bellOpen && (
              <div role="dialog" aria-label="Notifications" className="glass pop-in fixed inset-x-3 bottom-24 z-50 w-auto rounded-[28px] p-4 text-(--text) shadow-(--shadow-float) md:absolute md:inset-x-auto md:top-0 md:bottom-auto md:left-full md:mb-0 md:ml-4 md:w-[320px]">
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
                          <span className="block text-xs font-normal text-(--muted)">{new Date(n.at).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', second: '2-digit' })}</span>
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}
          </div>
          <button type="button" onClick={() => setCopilotOpen((v) => !v)} aria-expanded={copilotOpen}
            aria-label="Ops Copilot" title="Ops Copilot" className={itemCls(copilotOpen)}>
            <Sparkles size={20} aria-hidden />
            <Tip label="Ops Copilot" />
          </button>
          <span className="group relative hidden h-11 w-11 shrink-0 items-center justify-center md:flex" role="status"
            aria-label={`Live connection ${live}`} title={`Live: ${live}`}>
            <span className="relative flex h-2.5 w-2.5">
              <span className="absolute inline-flex h-full w-full animate-ping rounded-full opacity-60" style={{ background: liveColor }} />
              <span className="relative inline-flex h-2.5 w-2.5 rounded-full" style={{ background: liveColor }} />
            </span>
            <Tip label={live === 'live' ? 'Live updates on' : `Connection: ${live}`} />
          </span>
          <span className="group relative hidden shrink-0 md:block" title="Toggle theme">
            <ThemeToggle className="h-10 w-10 rounded-full text-(--float-muted) hover:bg-(--float-chip) hover:text-(--float-text) min-[400px]:h-11 min-[400px]:w-11" />
            <Tip label="Theme" />
          </span>
          <button type="button" onClick={signOut} disabled={signingOut} aria-label="Sign out" title="Sign out" className={`${itemCls(false)} hidden md:flex`}>
            <LogOut size={20} aria-hidden />
            <Tip label="Sign out" />
          </button>
        </div>

        {/* Avatar alone — portrait-style, distinct per role, no capsule */}
        <div ref={userRef} className="pop-in pointer-events-auto relative flex justify-center" style={{ animationDelay: '180ms' }}>
          <button type="button" onClick={() => setUserOpen((v) => !v)} aria-expanded={userOpen}
            aria-label={`Account: ${displayName}, ${roleLabel}`} title={`${displayName} — ${roleLabel}`}
            className="group relative shrink-0 rounded-full transition active:scale-[.98] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--accent)">
            <UserAvatar role={user.role} size={42} className="min-[400px]:h-[46px] min-[400px]:w-[46px]" />
            <span aria-hidden
              className={`absolute -right-1 -bottom-1 flex h-[18px] w-[18px] items-center justify-center rounded-full text-white ring-2 ring-(--float-solid) ${
                user.role === 'admin' ? 'bg-(--accent)' : 'bg-amber-500'}`}>
              {user.role === 'admin' ? <ShieldCheck size={12} /> : <Eye size={12} />}
            </span>
            <Tip label={`${displayName} · ${roleLabel}`} />
          </button>
          {userOpen && (
            <div role="dialog" aria-label="Account" className="glass pop-in absolute right-0 bottom-full z-50 mb-3 w-[min(84vw,260px)] rounded-[28px] p-4 text-(--text) shadow-(--shadow-float) md:top-auto md:bottom-0 md:left-full md:mb-0 md:ml-4">
              <p className="text-sm font-bold">{displayName}</p>
              <p className="text-xs text-(--muted)">{roleLabel} · {user.email}</p>
              {signOutError && <p role="alert" className="mt-2 text-sm font-medium text-(--danger-text)">{signOutError}</p>}
              {/* Theme + sign-out live once in the rail capsule — not repeated here. */}
            </div>
          )}
        </div>
      </nav>

      {(live === 'reconnecting' || live === 'offline' || backLive) && (
        <p role="status" className="capsule toast-in fixed top-[calc(var(--safe-t)+68px)] left-1/2 md:top-4 z-[650] flex max-w-[94vw] -translate-x-1/2 items-center gap-2 rounded-full px-4 py-2 text-center text-[12.5px] font-semibold sm:px-5 sm:text-[13px]">
          <span className={`h-2 w-2 rounded-full ${backLive ? 'live-dot bg-emerald-400' : 'animate-pulse bg-amber-400'}`} aria-hidden />
          {backLive ? 'Back live — data resynced' : live === 'offline' ? 'You are offline — showing last known data' : 'Reconnecting… data stays visible'}
        </p>
      )}
      <Copilot role={user.role} open={copilotOpen} onClose={() => setCopilotOpen(false)} />
      {/* Mobile: top app bar (logo · live · bell · avatar) */}
      <header className="glass-panel fixed inset-x-0 top-0 z-[620] flex items-center gap-1 px-3 min-[400px]:gap-2 min-[400px]:px-4 md:hidden" style={{paddingTop:'calc(var(--safe-t) + 8px)',paddingBottom:8}}>
        <Link href="/" aria-label="OpsBoard home" className="flex min-h-11 items-center gap-2 font-extrabold tracking-tight"><LogoMark size={32} engraved /><span className="hidden min-[400px]:inline">OpsBoard</span></Link>
        <span className="ml-auto flex items-center gap-1.5 rounded-full bg-(--chip) px-3 py-1.5 text-xs font-bold" role="status" aria-label={`Live connection ${live}`}>
          <span className="live-dot h-2 w-2 rounded-full" style={{background:liveColor}} aria-hidden />{live==='live'?'Live':live}
        </span>
        <ThemeToggle className="h-11 w-11 shrink-0 rounded-full text-(--muted) hover:bg-(--chip) hover:text-(--text)" />
        <button type="button" aria-label={unread?`Notifications, ${unread} unread`:'Notifications'} aria-expanded={bellOpen}
          onClick={()=>{setBellOpen(v=>!v); if(!bellOpen) markAllRead()}}
          className="relative flex h-11 w-11 items-center justify-center rounded-full hover:bg-(--chip) focus-visible:outline-2 focus-visible:outline-(--accent)">
          <Bell size={20} aria-hidden />
          {unread>0 && <span className="absolute top-0.5 right-0.5 flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-red-500 px-1 text-xs font-bold text-white" aria-hidden>{unread}</span>}
        </button>
        <button type="button" onClick={()=>setUserOpen(v=>!v)} aria-expanded={userOpen} aria-label={`Account: ${displayName}, ${roleLabel}`}
          className="flex h-11 w-11 items-center justify-center rounded-full focus-visible:outline-2 focus-visible:outline-(--accent)">
          <UserAvatar role={user.role} size={36} />
        </button>
      </header>
      {bellOpen && (<>
        <button type="button" aria-hidden tabIndex={-1} onClick={()=>setBellOpen(false)} className="fixed inset-0 z-[655] bg-black/35 backdrop-blur-[2px] md:hidden" />
        <div role="dialog" aria-label="Notifications" className="glass sheet-in fixed inset-x-0 bottom-0 z-[660] max-h-[80dvh] overflow-y-auto rounded-t-[28px] p-5 text-(--text) md:hidden" data-shell-dialog style={{paddingBottom:'calc(var(--safe-b) + 20px)'}}>
          <div className="sheet-handle mb-3" aria-hidden />
          <div className="flex items-center justify-between gap-3 pr-1"><h2 className="min-w-0 text-[18px] font-extrabold">Notifications</h2>
          <button type="button" aria-label="Close notifications" onClick={()=>setBellOpen(false)} className="flex h-11 w-11 items-center justify-center rounded-full hover:bg-(--chip)"><X size={18}/></button></div>
          {notifications.length===0 ? <p className="mt-3 text-sm text-(--muted)">No live events yet.</p> :
          <ul className="mt-2 flex flex-col pb-2">{notifications.map(n=>(
            <li key={n.id} className="flex items-start gap-3 border-b border-(--border) py-3 text-sm last:border-0">
              <span aria-hidden className="mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full" style={{background:{new:'#f5b301',completed:'#22a06b',cancelled:'#e5484d',assigned:'#2f6bff','picked-up':'#7c5cff',stale:'#9aa0aa',recovered:'#22a06b',anomaly:'#e5484d'}[n.kind]}} />
              <span className="min-w-0 flex-1 font-medium">{n.text}<span className="block text-xs font-normal text-(--muted)">{new Date(n.at).toLocaleTimeString('en-GB',{hour:'2-digit',minute:'2-digit'})}</span></span>
            </li>))}</ul>}
        </div></>)}
      {userOpen && (<>
        <button type="button" aria-hidden tabIndex={-1} onClick={()=>setUserOpen(false)} className="fixed inset-0 z-[655] bg-black/35 backdrop-blur-[2px] md:hidden" />
        <div role="dialog" aria-label="Account" className="glass sheet-in fixed inset-x-0 bottom-0 z-[660] rounded-t-[28px] p-5 text-(--text) md:hidden" data-shell-dialog style={{paddingBottom:'calc(var(--safe-b) + 20px)'}}>
          <div className="sheet-handle mb-4" aria-hidden />
          <p className="text-[18px] font-extrabold">{displayName}</p>
          <p className="text-sm text-(--muted)">{roleLabel} · {user.email}</p>
          {/* Theme lives once in the mobile header — not repeated here. Sign-out's only mobile home is this sheet. */}
          <button type="button" onClick={signOut} disabled={signingOut} className="mt-4 flex min-h-12 w-full items-center justify-center gap-2 rounded-full bg-(--secondary) text-sm font-semibold active:scale-[.98] disabled:opacity-60"><LogOut size={16} aria-hidden /> {signingOut ? 'Signing out…' : 'Sign out'}</button>
          {signOutError && <p role="alert" className="mt-2 text-sm font-medium text-(--danger-text)">{signOutError}</p>}
        </div></>)}
      {/* Mobile: bottom tab bar */}
      <nav aria-label="Main" className="glass-panel fixed inset-x-0 bottom-0 z-50 flex items-stretch justify-around px-1 md:hidden" style={{paddingTop:4,paddingBottom:'calc(var(--safe-b) + 6px)'}}>
        {NAV.filter(i=>i.href!=='/audit'||user.role==='admin').map(item=>{
          const active=item.match(pathname)
          return <Link key={item.label} href={item.href} aria-current={active?'page':undefined}
            className={`flex min-h-[60px] flex-1 flex-col items-center justify-center gap-0.5 rounded-[20px] text-xs font-bold ${active?'text-(--accent)':'text-(--muted)'}`}>
            {item.icon}<span>{item.label==='All Requests'?'Requests':item.label==='Audit Log'?'Audit':item.label}</span>
            <span aria-hidden className={`h-1 w-1 rounded-full ${active?'bg-(--accent)':'bg-transparent'}`} />
          </Link>})}
        <button type="button" onClick={()=>setCopilotOpen(v=>!v)} aria-expanded={copilotOpen} aria-label="Ops Copilot"
          className={`flex min-h-[60px] flex-1 flex-col items-center justify-center gap-0.5 rounded-[20px] text-xs font-bold ${copilotOpen?'text-(--accent)':'text-(--muted)'}`}>
          <Sparkles size={20} aria-hidden /><span>Copilot</span>
          <span aria-hidden className={`h-1 w-1 rounded-full ${copilotOpen?'bg-(--accent)':'bg-transparent'}`} />
        </button>
      </nav>
      <main className="relative z-10 min-w-0 pt-[calc(var(--safe-t)+60px)] pb-[calc(var(--tabbar-h)+var(--safe-b))] md:pt-0 md:pb-0 md:pl-[92px] xl:pl-[104px]">{children}</main>
    </div>
  )
}
