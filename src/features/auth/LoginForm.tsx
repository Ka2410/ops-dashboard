'use client'
import { useMutation } from '@tanstack/react-query'
import { api } from '@/lib/api'
import { Route } from 'lucide-react'
import { ThemeToggle } from '@/features/ui/shared'

export function LoginForm({ next, expired }: { next: string; expired: boolean }) {
  const login = useMutation({
    mutationFn: (form: FormData) => api('/api/auth/login', { method: 'POST', body: JSON.stringify(Object.fromEntries(form)) }),
    onSuccess: () => {
      const url = new URL(next, location.origin) // blocks open redirects
      location.assign(url.origin === location.origin ? url.href : '/')
    },
  })
  return (
    <div className="flex min-h-dvh flex-col lg:flex-row">
      <aside className="flex shrink-0 flex-col bg-[#111214] px-6 py-6 text-white lg:w-[340px] lg:px-8 lg:py-8">
        <div className="flex items-center gap-2.5">
          <span className="flex h-8 w-8 items-center justify-center rounded-full bg-(--accent)"><Route size={16} strokeWidth={2.4} aria-hidden /></span>
          <span className="text-[17px] font-bold tracking-tight">OpsBoard</span>
          <span className="ml-auto"><ThemeToggle className="h-9 w-9 rounded-full border border-white/15 bg-white/5 text-zinc-300 hover:text-white" /></span>
        </div>
        <div className="mt-10 hidden lg:block">
          <h2 className="text-2xl font-bold tracking-tight">Service request operations, live.</h2>
          <p className="mt-3 text-sm leading-relaxed text-zinc-400">
            Track requests on the board, watch providers move on the map, and act on pending work in real time.
          </p>
        </div>
        <p className="mt-auto hidden pt-10 text-xs text-zinc-500 lg:block">Synthetic demo data · no real customers</p>
      </aside>
      <main className="flex flex-1 items-center justify-center bg-(--panel) px-4 py-10">
        <form className="w-full max-w-sm rounded-[20px] border border-(--border) bg-(--card) p-7 shadow-(--shadow-float)"
          onSubmit={(e) => { e.preventDefault(); login.mutate(new FormData(e.currentTarget)) }}>
          <h1 className="text-xl font-bold tracking-tight">Sign in</h1>
          <p className="mt-1 text-sm text-(--muted)">Use a test account to open the operations board.</p>
          {expired && <p role="status" className="mt-4 rounded-2xl bg-(--chip) px-4 py-3 text-sm">Your session expired. Sign in again.</p>}
          <label className="mt-5 block text-sm font-medium">Email
            <input name="email" type="email" required autoComplete="username" placeholder="admin@example.com"
              className="mt-1.5 w-full rounded-full border border-(--border) bg-(--panel) px-4 py-2.5 text-sm outline-none placeholder:text-(--muted) focus:border-(--accent) focus:ring-2 focus:ring-(--accent)/25" />
          </label>
          <label className="mt-4 block text-sm font-medium">Password
            <input name="password" type="password" required autoComplete="current-password" placeholder="••••••••"
              className="mt-1.5 w-full rounded-full border border-(--border) bg-(--panel) px-4 py-2.5 text-sm outline-none placeholder:text-(--muted) focus:border-(--accent) focus:ring-2 focus:ring-(--accent)/25" />
          </label>
          {login.error && <p role="alert" className="mt-4 text-sm text-red-600">{login.error.message}</p>}
          <button disabled={login.isPending}
            className="mt-6 w-full rounded-full bg-(--accent) py-3 text-sm font-semibold text-white transition hover:bg-(--accent-hover) disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--accent)">
            {login.isPending ? 'Signing in…' : 'Sign in'}
          </button>
          <div className="mt-5 rounded-2xl bg-(--chip) px-4 py-3 text-xs leading-relaxed text-(--muted)">
            <p><strong className="text-(--text)">Admin:</strong> admin@example.com / Admin123!</p>
            <p><strong className="text-(--text)">Viewer:</strong> viewer@example.com / Viewer123!</p>
          </div>
        </form>
      </main>
    </div>
  )
}
