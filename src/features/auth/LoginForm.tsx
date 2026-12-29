'use client'
import { useMutation } from '@tanstack/react-query'
import { api } from '@/lib/api'

export function LoginForm({ next, expired }: { next: string; expired: boolean }) {
  const login = useMutation({
    mutationFn: (form: FormData) => api('/api/auth/login', { method: 'POST', body: JSON.stringify(Object.fromEntries(form)) }),
    onSuccess: () => {
      const url = new URL(next, location.origin) // blocks open redirects
      location.assign(url.origin === location.origin ? url.href : '/')
    },
  })
  return (
    <form className="mx-auto mt-24 flex max-w-sm flex-col gap-3 p-4"
      onSubmit={(e) => { e.preventDefault(); login.mutate(new FormData(e.currentTarget)) }}>
      <h1 className="text-xl font-semibold">Sign in</h1>
      {expired && <p role="status">Your session expired. Sign in again.</p>}
      <label>Email<input name="email" type="email" required className="w-full rounded border p-2" /></label>
      <label>Password<input name="password" type="password" required className="w-full rounded border p-2" /></label>
      {login.error && <p role="alert" className="text-red-600">{login.error.message}</p>}
      <button disabled={login.isPending} className="rounded bg-blue-600 p-2 text-white disabled:opacity-50">Sign in</button>
    </form>
  )
}
