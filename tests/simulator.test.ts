import { expect, it } from 'vitest'
import { tick } from '@/server/simulator'
import { store } from '@/server/store'

it('keeps pending requests available and one provider silent', () => {
  const silent = store().providers.get('PRV-10')!.version
  for (let i = 0; i < 90; i++) tick()
  expect([...store().requests.values()].filter((r) => r.status === 'pending').length).toBeGreaterThanOrEqual(5)
  expect(store().providers.get('PRV-10')!.version).toBe(silent)
})
