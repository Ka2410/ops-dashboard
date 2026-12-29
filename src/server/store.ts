import 'server-only'
import type { Provider, RequestStatus, ServiceRequest } from '@/shared/types'

type Store = { epoch: string; requests: Map<string, ServiceRequest>; providers: Map<string, Provider> }
const NAMES = ['Omar', 'Mona', 'Youssef', 'Salma', 'Karim', 'Nour', 'Hana', 'Tarek', 'Laila', 'Adel']
const at = (i: number) => ({ lat: 30.02 + (i % 7) * 0.01, lng: 31.2 + (i % 5) * 0.012 })

function seed(): Store {
  const now = Date.now()
  const iso = (minutesAgo: number) => new Date(now - minutesAgo * 60_000).toISOString()
  const providers: Provider[] = NAMES.map((name, i) => ({
    id: `PRV-${i + 1}`, name: `${name} Transport`, status: i < 8 ? 'busy' : 'available',
    location: at(i), lastLocationAt: iso(0), version: 1,
  }))
  const statuses: RequestStatus[] = ([['pending', 12], ['accepted', 8], ['completed', 10], ['cancelled', 6]] as const)
    .flatMap(([status, count]) => Array<RequestStatus>(count).fill(status))
  const requests: ServiceRequest[] = statuses.map((status, i) => {
    // accepted requests occupy PRV-1..8, one each
    const p = status === 'accepted' ? providers[i - 12] : status === 'completed' ? providers[i % 10] : null
    const created = 600 - i * 10
    const changed = iso(created - 5)
    return {
      id: `REQ-${1001 + i}`, customerName: `${NAMES[(i * 3) % 10]} ${NAMES[(i + 4) % 10]}`,
      provider: p ? { id: p.id, name: p.name } : null, status,
      pickup: at(i), destination: at(i + 3), createdAt: iso(created),
      updatedAt: status === 'pending' ? iso(created) : changed,
      acceptedAt: status === 'accepted' || status === 'completed' ? changed : null,
      completedAt: status === 'completed' ? changed : null,
      cancelledAt: status === 'cancelled' ? changed : null, version: 1,
    }
  })
  return {
    epoch: crypto.randomUUID(),
    requests: new Map(requests.map((r) => [r.id, r])),
    providers: new Map(providers.map((p) => [p.id, p])),
  }
}

const g = globalThis as typeof globalThis & { __store?: Store }
export const store = () => (g.__store ??= seed())
export const resetStore = () => { g.__store = seed() }
