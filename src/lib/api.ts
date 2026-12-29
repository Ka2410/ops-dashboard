export class ApiError extends Error {
  constructor(public status: number, message: string, public url = '') { super(message) }
}
let knownEpoch = ''
export const setKnownEpoch = (epoch: string) => { knownEpoch = epoch }
export async function api<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, init)
  if (res.ok && init?.method && init.method !== 'GET' && /\/(cancel|assign-nearest|reassign)(\?|$)/.test(url)) {
    // Manual journal changed: other tabs/pages in this browser must drop
    // their stale-journal SSE and refetch (tracking, audit, providers).
    try { new BroadcastChannel('ops-journal').postMessage({ url, at: Date.now() }) } catch {}
    dispatchEvent(new CustomEvent('ops-journal-changed', { detail: { url } }))
  }
  const epoch = res.headers.get('x-store-epoch')
  if (epoch) {
    if (knownEpoch && epoch !== knownEpoch) {
      // Response from a different world generation: never merge it in.
      dispatchEvent(new CustomEvent('ops-epoch-mismatch', { detail: epoch }))
      throw new ApiError(409, 'World changed, resyncing', url)
    }
    knownEpoch = epoch
  }
  const body = await res.json().catch(() => null)
  if (!res.ok) throw new ApiError(res.status, body?.error?.message ?? 'Request failed', url)
  return body as T
}
