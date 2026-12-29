// A single transient 401 (deploy race, instance churn, network blip)
// must never look like an expired session. Redirect to login only after
// /api/auth/me confirms 401 twice in a row; any success, 5xx, or network
// failure means "not confirmed" and the user stays where they are.
export type SessionCheck = () => Promise<number | null> // HTTP status, null = network error

export async function confirmSessionExpired(
  check: SessionCheck = async () => {
    try { return (await fetch('/api/auth/me')).status } catch { return null }
  },
  source = 'unknown endpoint',
  log: (msg: string) => void = (msg) => console.warn(msg),
): Promise<boolean> {
  const first = await check()
  if (first !== 401) {
    log(`[session] 401 from ${source} not confirmed (recheck: ${first ?? 'network error'}); staying signed in`)
    return false
  }
  const second = await check()
  if (second !== 401) {
    log(`[session] 401 from ${source} not confirmed twice (second recheck: ${second ?? 'network error'}); staying signed in`)
    return false
  }
  log(`[session] expiry confirmed by two 401s after ${source}; redirecting to login`)
  return true
}

let inFlight: Promise<boolean> | null = null
/** Dedupe concurrent 401s (many queries failing at once) into one check. */
export function confirmSessionExpiredOnce(source: string): Promise<boolean> {
  inFlight ??= confirmSessionExpired(undefined, source).finally(() => { inFlight = null })
  return inFlight
}
