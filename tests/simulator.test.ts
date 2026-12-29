import { beforeEach, expect, it } from 'vitest'
import { tick } from '@/server/simulator'
import { resetStore, store } from '@/server/store'

beforeEach(resetStore)

it('runs a coherent logistics cycle with a believable pending band', () => {
  const initialTotal = store().requests.size
  for (let i = 0; i < 120; i++) {
    tick()
    const providers = [...store().providers.values()]
    const requests = [...store().requests.values()]
    for (const p of providers) {
      if (p.phase === 'to-pickup' || p.phase === 'delivering') {
        // busy => exactly one active accepted shipment, owned by this provider
        expect(p.status).toBe('busy')
        const job = store().requests.get(p.activeRequestId!)
        expect(job?.status).toBe('accepted')
        expect(job?.provider?.id).toBe(p.id)
        if (p.phase === 'delivering') expect(job?.pickedUpAt).not.toBeNull()
      } else {
        expect(p.activeRequestId).toBeNull()
      }
    }
    const active = providers.filter((p) => p.activeRequestId).map((p) => p.activeRequestId)
    expect(new Set(active).size).toBe(active.length) // no double assignment
    expect(requests.filter((r) => r.status === 'pending').length).toBeGreaterThanOrEqual(3)
  }
  // arrivals replenished the queue and deliveries happened
  expect(store().requests.size).toBeGreaterThan(initialTotal)
  expect([...store().requests.values()].filter((r) => r.status === 'completed').length).toBeGreaterThan(10)
})

it('provider goes stale while available and recovers', () => {
  let sawOffline = false
  let recovered = false
  for (let i = 0; i < 80; i++) {
    tick()
    const p = store().providers.get('PRV-10')!
    if (p.phase === 'offline') sawOffline = true
    if (sawOffline && p.phase !== 'offline') recovered = true
  }
  expect(sawOffline).toBe(true)
  expect(recovered).toBe(true)
})
