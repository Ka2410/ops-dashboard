import { NextResponse } from 'next/server'
import { route } from '@/server/http'
import { summary } from '@/server/requests'
import { store } from '@/server/store'
// Public login preview: the same snapshot the board shows, aggregate
// counts only — never invented marketing numbers.
export const GET = route(() => {
  const s = summary()
  const providers = [...store().providers.values()]
  return NextResponse.json({ data: {
    deliveredToday: s.deliveriesToday, pending: s.pending, accepted: s.accepted,
    couriersLive: providers.filter((p) => p.status !== 'offline').length,
    couriersTotal: providers.length, tick: s.tick,
  } })
})
