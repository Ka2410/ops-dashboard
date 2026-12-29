'use client'
export function SignOut() {
  return <button className="w-full rounded-full border border-white/15 px-4 py-2 text-sm font-medium text-zinc-200 transition hover:bg-white/10 focus-visible:outline-2 focus-visible:outline-(--accent)" onClick={async () => {
    const res = await fetch('/api/auth/logout', { method: 'POST' }).catch(() => null)
    if (res?.ok) location.replace('/login') // full load drops the query cache
    else window.alert('Sign out failed. Try again.')
  }}>Sign out</button>
}
