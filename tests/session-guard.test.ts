import { describe, expect, it, vi } from 'vitest'
import { confirmSessionExpired } from '@/lib/session-guard'

const seq = (...statuses: (number | null)[]) => {
  let i = 0
  return vi.fn(async () => statuses[Math.min(i++, statuses.length - 1)])
}

describe('confirmSessionExpired', () => {
  it('confirms expiry only after two consecutive 401s', async () => {
    const check = seq(401, 401)
    await expect(confirmSessionExpired(check, '/api/requests', () => {})).resolves.toBe(true)
    expect(check).toHaveBeenCalledTimes(2)
  })

  it('a transient 401 followed by a healthy session does not expire', async () => {
    await expect(confirmSessionExpired(seq(401, 200), '/api/requests', () => {})).resolves.toBe(false)
  })

  it('a healthy first recheck stops immediately (no second call)', async () => {
    const check = seq(200)
    await expect(confirmSessionExpired(check, '/api/providers', () => {})).resolves.toBe(false)
    expect(check).toHaveBeenCalledTimes(1)
  })

  it('network errors and 5xx never expire the session', async () => {
    await expect(confirmSessionExpired(seq(null), 'x', () => {})).resolves.toBe(false)
    await expect(confirmSessionExpired(seq(401, null), 'x', () => {})).resolves.toBe(false)
    await expect(confirmSessionExpired(seq(503), 'x', () => {})).resolves.toBe(false)
    await expect(confirmSessionExpired(seq(401, 503), 'x', () => {})).resolves.toBe(false)
  })

  it('logs the endpoint that produced the original 401', async () => {
    const log = vi.fn()
    await confirmSessionExpired(seq(200), '/api/requests?page=2', log)
    expect(log.mock.calls[0][0]).toContain('/api/requests?page=2')
  })
})
