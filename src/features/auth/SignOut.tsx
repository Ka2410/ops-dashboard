'use client'
export function SignOut() {
  return <button className="underline" onClick={async () => {
    const res = await fetch('/api/auth/logout', { method: 'POST' }).catch(() => null)
    if (res?.ok) location.assign('/login') // full load drops the query cache
    else window.alert('Sign out failed. Try again.')
  }}>Sign out</button>
}
