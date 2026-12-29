'use client'
import { ArrowRight, Check, Eye, MapPin, ShieldCheck, UserPlus, X } from 'lucide-react'
import { useEffect, useState } from 'react'
import { ThemeToggle, prefersReducedMotion } from '@/features/ui/shared'
import { LogoLockup, UserAvatar } from '@/features/ui/Logo'
import { MiniMap } from './MiniMap'

export const WELCOME_KEY = 'opsboard-welcome-done'
const SCREENS = [
  { title: 'Every shipment, live.', body: 'Watch a route draw itself across Cairo while its courier travels it — and a new request pulse in. No refreshing, no guessing where a delivery is.' },
  { title: 'Assign in one tap.', body: 'Open a request and assign the nearest courier: watch them light up on the map and their route to pickup draw itself.' },
  { title: 'Admins act. Viewers watch.', body: 'The same board, two roles. Switch to a viewer and the action buttons fade away — the API itself blocks anything they should not do.' },
]

/** Slide 2 demo card: Assign Nearest glows, then "found" confirmation fades in. */
function AssignDemo() {
  const [found, setFound] = useState(false)
  useEffect(() => {
    if (prefersReducedMotion()) { const t = setTimeout(() => setFound(true), 0); return () => clearTimeout(t) }
    let t = setTimeout(() => setFound(true), 2600)
    const iv = setInterval(() => {
      setFound(false)
      t = setTimeout(() => setFound(true), 2600)
    }, 9000)
    return () => { clearTimeout(t); clearInterval(iv) }
  }, [])
  return (
    <div className="glass pop-in absolute right-3 bottom-3 w-[min(256px,calc(100%-24px))] rounded-[20px] p-4 shadow-(--shadow-float) sm:right-4 sm:bottom-4">
      <p className="text-xs text-(--muted)">Request <strong className="text-(--text)">REQ-1036</strong> · Pending</p>
      <p className="mt-1 text-[20px] leading-6 font-extrabold tracking-[-0.02em]">Omar Karim</p>
      <span className={`btn-primary mt-3 flex items-center justify-center gap-2 rounded-full py-2 text-[13px] font-semibold text-white ${found ? '' : 'assign-glow'}`}>
        <UserPlus size={14} aria-hidden /> Assign Nearest
      </span>
      <p aria-hidden className={`morph-fade mt-2 flex items-center gap-2 text-[12px] font-semibold text-emerald-600 ${found ? 'translate-y-0 opacity-100' : 'translate-y-1 opacity-0'}`}>
        <Check size={14} /> Karim Transport · 700 m away
      </p>
    </div>
  )
}

/** Slide 3 demo: same card morphs Admin → Viewer on a calm loop. */
function RoleMorphDemo() {
  const [viewer, setViewer] = useState(false)
  useEffect(() => {
    if (prefersReducedMotion()) { const t = setTimeout(() => setViewer(true), 0); return () => clearTimeout(t) }
    const t1 = setTimeout(() => setViewer(true), 2400)
    const iv = setInterval(() => setViewer((v) => !v), 5200)
    return () => { clearTimeout(t1); clearInterval(iv) }
  }, [])
  return (
    <div className="glass pop-in absolute bottom-3 left-3 w-[min(272px,calc(100%-24px))] rounded-[20px] p-4 shadow-(--shadow-float) sm:bottom-4 sm:left-4">
      <div className="flex items-center gap-2">
        <span className="relative h-10 w-10 shrink-0">
          <span className={`morph-fade absolute inset-0 ${viewer ? 'scale-90 opacity-0' : 'scale-100 opacity-100'}`}><UserAvatar role="admin" size={40} /></span>
          <span className={`morph-fade absolute inset-0 ${viewer ? 'scale-100 opacity-100' : 'scale-90 opacity-0'}`}><UserAvatar role="viewer" size={40} /></span>
        </span>
        <span className="min-w-0">
          <span className="block text-sm font-bold tracking-tight">{viewer ? 'Read-only Viewer' : 'Operations Admin'}</span>
          <span className="block text-[11px] text-(--muted)">{viewer ? 'Sees everything, changes nothing' : 'Runs the whole board'}</span>
        </span>
        <span className={`morph-fade ml-auto inline-flex items-center gap-1 rounded-full bg-[rgba(247,209,84,.45)] px-2 py-1 text-[11px] font-bold text-[#7a5b00] ${viewer ? 'translate-y-0 opacity-100' : 'translate-y-1 opacity-0'}`}>
          <Eye size={12} aria-hidden /> Read-only
        </span>
      </div>
      <div aria-hidden className={`morph-fade mt-4 flex gap-2 ${viewer ? 'pointer-events-none translate-y-1 opacity-0' : 'translate-y-0 opacity-100'}`}>
        <span className="btn-primary flex flex-1 items-center justify-center gap-2 rounded-full py-2 text-[12px] font-semibold text-white">
          <UserPlus size={14} /> Assign Nearest
        </span>
        <span className="flex flex-1 items-center justify-center rounded-full bg-(--secondary) py-2 text-[12px] font-semibold">Cancel Request</span>
      </div>
      <p aria-hidden className={`morph-fade text-center text-[12px] font-medium text-(--muted) ${viewer ? '-mt-7 translate-y-0 opacity-100' : 'translate-y-1 opacity-0'}`}>
        <ShieldCheck size={14} className="mr-1 inline text-(--accent)" /> Actions blocked by the API
      </p>
    </div>
  )
}

export function Welcome() {
  const [step, setStep] = useState(0)
  const finish = () => {
    try { localStorage.setItem(WELCOME_KEY, '1') } catch { /* private mode */ }
    location.assign('/login')
  }
  useEffect(() => {
    fetch('/api/auth/me').then((r) => { if (r.ok) location.assign('/') }).catch(() => {})
  }, [])
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'ArrowRight') setStep((s) => Math.min(SCREENS.length - 1, s + 1))
      if (e.key === 'Enter' && !(e.target instanceof HTMLButtonElement)) { if (step === SCREENS.length - 1) finish(); else setStep(step + 1) }
      if (e.key === 'ArrowLeft') setStep((s) => Math.max(0, s - 1))
      if (e.key === 'Escape') finish()
    }
    addEventListener('keydown', onKey); return () => removeEventListener('keydown', onKey)
  }, [step])
  const last = step === SCREENS.length - 1
  return (
    <main className="warm-panel flex min-h-dvh flex-col px-4 sm:px-6 lg:px-8" style={{paddingTop:'calc(var(--safe-t) + 16px)',paddingBottom:'calc(var(--safe-b) + 16px)'}}>
      <header className="mx-auto flex w-full max-w-6xl items-center gap-2">
        <span className="engraved"><LogoLockup size={38} engraved /></span>
        <span className="ml-auto flex items-center gap-2">
          <ThemeToggle className="h-11 w-11 rounded-full border border-(--border) bg-(--card) text-(--muted) hover:text-(--text)" />
          <button type="button" onClick={finish} className="inline-flex min-h-11 items-center gap-1 rounded-full bg-(--card) px-4 py-2 text-sm font-semibold shadow-(--shadow-card) transition hover:opacity-80 active:scale-95 focus-visible:outline-2 focus-visible:outline-(--accent)">
            Skip intro <X size={14} aria-hidden />
          </button>
        </span>
      </header>

      <section className="mx-auto grid w-full max-w-6xl flex-1 content-start gap-4 py-4 sm:gap-8 sm:py-10 lg:grid-cols-2 lg:content-center lg:items-center" aria-label="Welcome tour">
        <div key={step} className="slide-copy order-2 lg:order-1" aria-live="polite">
          <p className="text-xs font-bold tracking-[.18em] text-(--accent) uppercase">Step {step + 1} of {SCREENS.length}</p>
          <h1 className="mt-2 text-[32px] leading-[1.08] min-[400px]:text-[34px] font-extrabold tracking-tight sm:mt-3 sm:text-5xl">{SCREENS[step].title}</h1>
          <p className="mt-3 max-w-md text-[15px] leading-relaxed text-(--muted) sm:mt-4 sm:text-base">{SCREENS[step].body}</p>
          <div className="route-progress mt-6 max-w-[240px] sm:mt-8" role="progressbar" aria-label="Intro progress" aria-valuemin={1} aria-valuemax={SCREENS.length} aria-valuenow={step + 1}>
            <span className="track" aria-hidden />
            <span className="fill" aria-hidden style={{ width: `calc(${(step / (SCREENS.length - 1)) * 100}% - ${(step / (SCREENS.length - 1)) * 20}px)` }} />
            {SCREENS.map((_, i) => (
              <button key={i} type="button" aria-label={`Go to slide ${i + 1}`} aria-current={i === step ? 'step' : undefined}
                onClick={() => setStep(i)} style={{ left: `calc(${(i / (SCREENS.length - 1)) * 100}% - ${(i / (SCREENS.length - 1)) * 20 - 10}px)` }}
                className={`node cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-(--accent) ${i <= step ? 'on' : ''}`} />
            ))}
          </div>
          <div className="mt-6 flex flex-wrap items-center gap-3">
            <button type="button" onClick={() => (last ? finish() : setStep(step + 1))}
              className="btn-primary inline-flex min-h-[52px] flex-1 items-center justify-center gap-2 rounded-full px-7 py-3.5 text-[15px] font-semibold text-white sm:flex-none sm:text-sm transition active:scale-[.98] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--accent)">
              {last ? 'Get Started' : 'Next'} <ArrowRight size={16} aria-hidden />
            </button>
            {step > 0 && (
              <button type="button" onClick={() => setStep(step - 1)} className="min-h-[52px] rounded-full bg-(--secondary) px-6 py-3.5 text-sm font-semibold transition hover:opacity-80 active:scale-[.98] focus-visible:outline-2 focus-visible:outline-(--accent)">Back</button>
            )}
            <span className="text-xs text-(--muted)">Shown once — skip anytime.</span>
          </div>
        </div>

        <div className="relative order-1 lg:order-2">
          <div key={step} className="stage-morph glass-panel overflow-hidden rounded-[28px]">
            <MiniMap scene={String(step) as '0' | '1' | '2'} className="h-[32dvh] min-h-[220px] w-full min-[480px]:h-[380px] lg:h-[440px]" />
          </div>
          {(
            <div aria-hidden={step !== 0} className={`glass morph-fade absolute bottom-3 left-3 flex max-w-[calc(100%-24px)] items-center gap-2 rounded-full py-2 pr-4 pl-2 sm:bottom-5 sm:left-5 sm:pr-5 ${step === 0 ? 'translate-y-0 opacity-100' : 'pointer-events-none translate-y-2 opacity-0'}`}>
              <span className="flex h-9 w-9 items-center justify-center rounded-full bg-(--accent) text-white"><MapPin size={16} aria-hidden /></span>
              <span className="text-sm font-semibold">Live in Cairo<span className="block text-[11px] font-medium text-(--muted)">Route drawing · courier moving · new request</span></span>
            </div>
          )}
          <div aria-hidden={step !== 1} className={`morph-fade ${step === 1 ? 'opacity-100' : 'pointer-events-none opacity-0'}`}><AssignDemo /></div>
          <div aria-hidden={step !== 2} className={`morph-fade ${step === 2 ? 'opacity-100' : 'pointer-events-none opacity-0'}`}><RoleMorphDemo /></div>
        </div>
      </section>
    </main>
  )
}
