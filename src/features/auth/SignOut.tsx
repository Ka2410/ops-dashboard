'use client'
import { useState } from 'react'

/** Ends the session, then verifies it is really gone before redirecting.
 *  Returns an error message to show inline, or null on success. */
export async function performSignOut(): Promise<string | null> {
  const res = await fetch('/api/auth/logout', { method: 'POST' }).catch(() => null)
  if (!res?.ok) return 'Sign out failed — the server did not confirm. You are still signed in; try again.'
  const me = await fetch('/api/auth/me', { cache: 'no-store' }).catch(() => null)
  if (me?.ok) return 'Sign out did not take effect — you are still signed in. Try again.'
  try { sessionStorage.removeItem('ops-selected') } catch {}
  location.replace('/login')
  return null
}

export function SignOut() {
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  return (
    <span className="block">
      <button type="button" disabled={busy} className="min-h-11 w-full rounded-full border border-white/15 px-4 py-2 text-sm font-medium text-zinc-200 transition hover:bg-white/10 disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-(--accent)"
        onClick={async () => { setBusy(true); setError(''); const e = await performSignOut(); if (e) { setError(e); setBusy(false) } }}>
        {busy ? 'Signing out…' : 'Sign out'}
      </button>
      {error && <span role="alert" className="mt-2 block text-sm font-medium text-(--danger-text)">{error}</span>}
    </span>
  )
}
