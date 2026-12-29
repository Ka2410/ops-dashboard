import 'server-only'
import type { LiveEvent, Provider, ServiceRequest } from '@/shared/types'
import { store } from './store'

const g = globalThis as typeof globalThis & { __subs?: Set<(e: LiveEvent) => void> }
const subs = (g.__subs ??= new Set())
let suppressed = 0
/** Replay builds state silently; live clients diff snapshots instead. */
export const setPublishSuppressed = (v: boolean) => { suppressed += v ? 1 : -1 }
export const subscribe = (fn: (e: LiveEvent) => void) => { subs.add(fn); return () => { subs.delete(fn) } }

export function publish(type: LiveEvent['type'], data: ServiceRequest | Provider) {
  if (suppressed > 0) return
  const event = { eventId: crypto.randomUUID(), epoch: store().epoch, occurredAt: new Date().toISOString(),
    type, entityId: data.id, version: data.version, data } as LiveEvent
  subs.forEach((fn) => fn(event))
}

export function publishAlert(kind: string, text: string) {
  if (suppressed > 0) return
  const event = { eventId: crypto.randomUUID(), epoch: store().epoch, occurredAt: new Date().toISOString(),
    type: 'alert', entityId: kind, version: 1, data: { kind, text } } as LiveEvent
  subs.forEach((fn) => fn(event))
}
