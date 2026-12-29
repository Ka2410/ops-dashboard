import { expect, it } from 'vitest'
import { createDeduper, pickNewer } from '@/features/live/merge'

it('ignores older versions', () => {
  expect(pickNewer({ version: 3 }, { version: 2 }).version).toBe(3)
  expect(pickNewer({ version: 3 }, { version: 4 }).version).toBe(4)
})
it('ignores a duplicate eventId', () => {
  const accept = createDeduper()
  expect([accept('a'), accept('a')]).toEqual([true, false])
})
