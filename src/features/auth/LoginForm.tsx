'use client'
import { useMutation } from '@tanstack/react-query'
import { Play } from 'lucide-react'
import Link from 'next/link'
import { useEffect, useRef, useState } from 'react'
import { api } from '@/lib/api'
import { MiniMap } from '@/features/onboarding/MiniMap'
import { WELCOME_KEY } from '@/features/onboarding/Welcome'
import { CountUp, ThemeToggle, prefersReducedMotion } from '@/features/ui/shared'
import { LogoLockup, UserAvatar } from '@/features/ui/Logo'
import type { Role } from '@/shared/types'

const DEMO: { label: string; role: Role; name: string; email: string; password: string; hint: string }[] = [
  { label: 'Admin', role: 'admin', name: 'Operations Admin', email: 'admin@example.com', password: 'Admin123!', hint: 'assign + cancel' },
  { label: 'Viewer', role: 'viewer', name: 'Read-only Viewer', email: 'viewer@example.com', password: 'Viewer123!', hint: 'watch safely' },
]

/** Floating live stat card over the login map — numbers breathe, never jump. */
function LiveStatCard() {
  const [delivered, setDelivered] = useState(128)
  const [pending, setPending] = useState(5)
  useEffect(() => {
    if (prefersReducedMotion()) return
    const iv = setInterval(() => {
      setDelivered((d) => d + 1)
      setPending((p) => Math.max(3, Math.min(8, p + (Math.random() > 0.5 ? 1 : -1))))
    }, 5200)
    return () => clearInterval(iv)
  }, [])
  return (
    <div className="glass absolute top-6 right-6 flex items-center gap-4 rounded-[20px] px-5 py-4 shadow-(--shadow-float)">
      <span>
        <span className="block text-[22px] leading-none font-extrabold tracking-tight tabular-nums"><CountUp value={delivered} /></span>
        <span className="mt-1 block text-[11px] font-medium text-(--muted)">delivered today</span>
      </span>
      <span className="h-9 w-px bg-(--border)" aria-hidden />
      <span>
        <span className="block text-[22px] leading-none font-extrabold tracking-tight tabular-nums"><CountUp value={pending} /></span>
        <span className="mt-1 block text-[11px] font-medium text-(--muted)">pending now</span>
      </span>
      <span className="h-9 w-px bg-(--border)" aria-hidden />
      <span>
        <span className="flex items-center gap-2 text-[22px] leading-none font-extrabold tracking-tight">
          <span className="h-2.5 w-2.5 live-dot rounded-full bg-emerald-500" aria-hidden />10
        </span>
        <span className="mt-1 block text-[11px] font-medium text-(--muted)">couriers live</span>
      </span>
    </div>
  )
}

export function LoginForm({ next, expired }: { next: string; expired: boolean }) {
  const formRef = useRef<HTMLFormElement>(null)
  const [picked, setPicked] = useState<Role | null>(null)
  useEffect(() => {
    try { if (!localStorage.getItem(WELCOME_KEY)) location.replace('/welcome') } catch { /* private mode */ }
    const clear = () => { const f = formRef.current; if (!f) return
      ;(f.elements.namedItem('email') as HTMLInputElement).value = ''
      ;(f.elements.namedItem('password') as HTMLInputElement).value = ''; setPicked(null) }
    clear(); addEventListener('pageshow', clear); return () => removeEventListener('pageshow', clear)
  }, [])
  const login = useMutation({
    mutationFn: (form: FormData) => api('/api/auth/login', { method: 'POST', body: JSON.stringify(Object.fromEntries(form)) }),
    onSuccess: () => {
      const url = new URL(next, location.origin)
      location.assign(url.origin === location.origin ? url.href : '/')
    },
  })
  const fill = (d: (typeof DEMO)[number]) => {
    const f = formRef.current
    if (!f) return
    ;(f.elements.namedItem('email') as HTMLInputElement).value = d.email
    ;(f.elements.namedItem('password') as HTMLInputElement).value = d.password
    setPicked(d.role)
  }
  return (
    <div className="warm-panel flex min-h-dvh flex-col lg:flex-row">
      <main className="relative flex flex-1 items-start justify-center px-4 sm:items-center sm:py-10" style={{paddingTop:'calc(var(--safe-t) + 20px)',paddingBottom:'calc(var(--safe-b) + 24px)'}}>
        <div aria-hidden className="pointer-events-none absolute inset-0 overflow-hidden">
          <div className="absolute -top-32 -left-32 h-96 w-96 rounded-full bg-[rgba(47,107,255,.14)] blur-3xl" />
          <div className="absolute -right-24 -bottom-32 h-96 w-96 rounded-full bg-[rgba(245,158,11,.16)] blur-3xl" />
        </div>
        <div className="relative w-full max-w-sm">
          <div className="mb-5 flex items-center sm:mb-7">
            <span className="engraved"><LogoLockup size={42} engraved /></span>
            <span className="ml-auto"><ThemeToggle className="h-11 w-11 rounded-full border border-(--border) bg-(--card) text-(--muted) hover:text-(--text)" /></span>
          </div>
          <form ref={formRef} className="glass pop-in rounded-[28px] p-5 min-[400px]:p-7"
            onSubmit={(e) => { e.preventDefault(); login.mutate(new FormData(e.currentTarget)) }}>
            <h1 className="text-[28px] leading-8 font-extrabold tracking-[-0.02em]">Welcome back</h1>
            <p className="mt-1 text-sm text-(--muted)">Sign in to the live operations board.</p>
            {expired && <p role="status" className="mt-4 rounded-[20px] bg-(--chip) px-4 py-3 text-sm">Your session expired. Sign in again.</p>}
            <div className="mt-5 flex flex-col gap-2" role="group" aria-label="Demo accounts">
              {DEMO.map((d) => (
                <button key={d.label} type="button" onClick={() => fill(d)} aria-pressed={picked === d.role}
                  className={`flex min-h-16 items-center gap-3 rounded-[20px] px-4 py-2.5 text-left transition active:scale-[.98] focus-visible:outline-2 focus-visible:outline-(--accent) ${
                    picked === d.role
                      ? 'bg-(--card) shadow-[inset_0_0_0_2px_var(--accent),0_8px_24px_rgba(47,107,255,.16)]'
                      : 'bg-(--chip)/70 hover:bg-(--chip)'}`}>
                  <UserAvatar role={d.role} size={38} />
                  <span className="min-w-0 flex-1">
                    <span className="block text-[13px] font-bold tracking-tight">{d.name}</span>
                    <span className="block truncate text-[11px] text-(--muted)">{d.email} · {d.hint}</span>
                  </span>
                  <span className={`rounded-full px-2 py-1 text-[11px] font-bold ${d.role === 'admin' ? 'bg-[rgba(125,184,255,.30)] text-[#1d4fd0]' : 'bg-[rgba(247,209,84,.38)] text-[#7a5b00]'}`}>{d.label}</span>
                </button>
              ))}
            </div>
            <label className="mt-5 block text-sm font-medium">Email
              <input name="email" type="email" required autoComplete="off" placeholder="admin@example.com"
                className="mt-2 h-[52px] w-full rounded-full border border-(--border) bg-(--panel) px-4 py-3 text-sm outline-none placeholder:text-(--muted) focus:border-(--accent) focus:ring-2 focus:ring-(--accent)/25" />
            </label>
            <label className="mt-4 block text-sm font-medium">Password
              <input name="password" type="password" required autoComplete="new-password" placeholder="••••••••"
                className="mt-2 h-[52px] w-full rounded-full border border-(--border) bg-(--panel) px-4 py-3 text-sm outline-none placeholder:text-(--muted) focus:border-(--accent) focus:ring-2 focus:ring-(--accent)/25" />
            </label>
            {login.error && <p role="alert" className="mt-4 rounded-[20px] bg-red-500/10 px-4 py-3 text-sm font-medium text-red-600">{login.error.message}</p>}
            <button disabled={login.isPending}
              className="btn-primary mt-6 min-h-[52px] w-full rounded-full py-3.5 text-sm font-semibold text-white transition active:scale-[.98] disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--accent)">
              {login.isPending ? 'Signing in…' : 'Sign in'}
            </button>
            <p className="mt-4 text-center text-xs text-(--muted)">Tap a demo account above to fill it in.</p>
          </form>
          <p className="mt-5 text-center">
            <Link href="/welcome" className="inline-flex min-h-11 items-center gap-2 rounded-full px-3 text-[13px] font-semibold text-(--accent) hover:underline focus-visible:outline-2 focus-visible:outline-(--accent)">
              <Play size={14} aria-hidden /> Watch intro
            </Link>
            <span className="mt-2 block text-xs text-(--muted)">Synthetic demo data · no real customers</span>
          </p>
        </div>
      </main>
      <aside className="relative hidden shrink-0 p-4 pl-0 lg:block lg:w-[48%] xl:w-[52%]" aria-hidden>
        <div className="relative h-full overflow-hidden rounded-[28px] border border-(--border)/60 shadow-(--shadow-float)">
          <MiniMap scene="login" className="h-full min-h-[560px] w-full" />
          <div className="glass absolute bottom-6 left-6 max-w-sm rounded-[20px] p-5 shadow-(--shadow-float)">
            <h2 className="text-[20px] leading-6 font-extrabold tracking-[-0.02em]">Service request operations, live.</h2>
            <p className="mt-2 text-sm leading-relaxed text-(--muted)">Routes draw themselves on real Cairo roads while couriers keep moving.</p>
          </div>
          <LiveStatCard />
          <span className="capsule absolute top-6 left-6 flex items-center gap-2 rounded-full px-4 py-2 text-xs font-semibold">
            <span className="h-2 w-2 live-dot rounded-full bg-emerald-400" /> Live preview
          </span>
        </div>
      </aside>
    </div>
  )
}
