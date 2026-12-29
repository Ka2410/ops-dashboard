export class ApiError extends Error {
  constructor(public status: number, message: string, public url = '') { super(message) }
}
export async function api<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, init)
  const body = await res.json().catch(() => null)
  if (!res.ok) throw new ApiError(res.status, body?.error?.message ?? 'Request failed', url)
  return body as T
}
