'use client'
import { useQueryClient } from '@tanstack/react-query'
import { createContext, useCallback, useContext, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import type { LiveEvent, Provider, ServiceRequest } from '@/shared/types'
import { createDeduper, pickNewer } from './merge'
import { confirmSessionExpiredOnce } from '@/lib/session-guard'
import { setKnownEpoch } from '@/lib/api'

export type LiveState = 'connecting' | 'live' | 'reconnecting' | 'offline'
type State = LiveState
const LiveContext = createContext<LiveState>('connecting')
export const useLiveState = () => useContext(LiveContext)

export type AppNotification = { id: string; kind: 'new' | 'completed' | 'cancelled' | 'assigned' | 'picked-up' | 'stale' | 'recovered' | 'anomaly'; text: string; at: number; read: boolean }
type Notifications = { items: AppNotification[]; unread: number; latest: AppNotification | null; markAllRead: () => void }
const NotificationsContext = createContext<Notifications>({ items: [], unread: 0, latest: null, markAllRead: () => {} })
export const useNotifications = () => useContext(NotificationsContext)

const EMPTY: AppNotification[] = []
let storedCache: { raw: string | null; items: AppNotification[] } = { raw: null, items: EMPTY }
function storedSnapshot(): AppNotification[] {
  try {
    const raw = localStorage.getItem('ops-notifications')
    if (raw !== storedCache.raw) {
      const parsed = raw ? JSON.parse(raw) : []
      storedCache = { raw, items: Array.isArray(parsed) ? parsed.slice(0, 30) : EMPTY }
    }
  } catch { return EMPTY }
  return storedCache.items
}
const emptySnapshot = () => EMPTY
const subscribeStored = (cb: () => void) => {
  addEventListener('storage', cb)
  return () => removeEventListener('storage', cb)
}

export function LiveProvider({ children }: { children: React.ReactNode }) {
  const client = useQueryClient()
  const [state, setState] = useState<State>('connecting')
  // Presentation persistence only: the bell survives reloads instead of
  // resetting its unread count to zero. No domain state lives here.
  // Stored notifications are an external store: useSyncExternalStore gives
  // the server snapshot (empty) for hydration, then the localStorage value
  // right after — reading localStorage in a state initializer made the
  // unread badge differ from SSR and React threw a hydration mismatch
  // (the dev overlay's second issue).
  const stored = useSyncExternalStore(subscribeStored, storedSnapshot, emptySnapshot)
  const [liveItems, setLiveItems] = useState<AppNotification[]>([])
  const [readIds, setReadIds] = useState<ReadonlySet<string>>(new Set())
  const items = [...liveItems,
    ...stored.filter((n) => !liveItems.some((o) => o.id === n.id))
      .map((n) => (readIds.has(n.id) ? { ...n, read: true } : n))].slice(0, 30)
  const persistArmed = useRef(false)
  useEffect(() => {
    // Skip the mount run: that render still carries the empty server
    // snapshot, so persisting it would wipe the stored notifications
    // before useSyncExternalStore swaps in the localStorage value.
    if (!persistArmed.current) { persistArmed.current = true; return }
    try { localStorage.setItem('ops-notifications', JSON.stringify(items.slice(0, 30))) } catch {}
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [liveItems, readIds])
  const prevStatus = useRef(new Map<string, string>())
  const prevPickedUp = useRef(new Map<string, string | null>())
  const staleNotified = useRef(new Set<string>())
  const recentText = useRef(new Map<string, number>())
  const push = useCallback((kind: AppNotification['kind'], text: string) => {
    // Anomaly conditions re-alert server-side; don't spam the bell with
    // the identical text more than once a minute.
    const last = recentText.current.get(text) ?? 0
    if (kind === 'anomaly' && Date.now() - last < 60_000) return
    recentText.current.set(text, Date.now())
    const n: AppNotification = { id: crypto.randomUUID(), kind, text, at: Date.now(), read: false }
    setLiveItems((old) => [n, ...old].slice(0, 30))
  }, [])
  const markAllRead = useCallback(() => {
    setLiveItems((old) => old.map((n) => ({ ...n, read: true })))
    setReadIds(new Set(storedSnapshot().map((n) => n.id)))
  }, [])

  useEffect(() => {
    let source: EventSource | undefined
    let retry: ReturnType<typeof setTimeout> | undefined
    let watchdog: ReturnType<typeof setTimeout> | undefined
    let throttle: ReturnType<typeof setTimeout> | undefined
    let attempts = 0, epoch = '', stopped = false
    const fresh = createDeduper()

    // cancel first, so a fetch that started before the change cannot win
    const resync = async (queryKey: string[]) => {
      await client.cancelQueries({ queryKey })
      await client.invalidateQueries({ queryKey })
    }
    const alive = () => {
      clearTimeout(watchdog)
      watchdog = setTimeout(fail, 25_000)
    }
    function close() { source?.close(); clearTimeout(watchdog); clearTimeout(retry) }
    async function fail() {
      close()
      if (stopped) return
      setState(navigator.onLine && attempts < 3 ? 'reconnecting' : 'offline')
      if (await confirmSessionExpiredOnce('/api/events (SSE)')) {
        if (!stopped) location.assign('/login?reason=expired')
        return
      }
      if (stopped) return
      clearTimeout(retry)
      retry = setTimeout(connect, [1, 2, 4, 8, 15][Math.min(attempts++, 4)] * 1000)
    }
    function connect() {
      close()
      source = new EventSource('/api/events')
      alive()
      source.onerror = () => void fail()
      source.addEventListener('ping', alive)
      source.addEventListener('hello', (m) => {
        const next = JSON.parse(m.data).epoch
        if (epoch && epoch !== next) {
          void client.resetQueries({ queryKey: ['requests'] })
          void client.resetQueries({ queryKey: ['providers'] })
        }
        epoch = next; setKnownEpoch(next)
        attempts = 0
        setState('live')
        alive()
        void resync(['requests'])
        void resync(['providers'])
        void fetch('/api/requests?pageSize=50').then((r) => r.ok ? r.json() : null).then((b) => {
          for (const r of b?.data ?? []) { if (!prevStatus.current.has(r.id)) prevStatus.current.set(r.id, r.status); if (!prevPickedUp.current.has(r.id)) prevPickedUp.current.set(r.id, r.pickedUpAt) }
        }).catch(() => {})
      })
      source.addEventListener('update', (m) => {
        alive()
        const e: LiveEvent = JSON.parse(m.data)
        if (!fresh(e.eventId)) return
        if (e.type === 'request.updated') {
          const prev = prevStatus.current.get(e.entityId)
          const prevPicked = prevPickedUp.current.get(e.entityId)
          if (!prevPicked && e.data.pickedUpAt) push('picked-up', `${e.entityId} picked up, delivering`)
          prevPickedUp.current.set(e.entityId, e.data.pickedUpAt)
          if (prev && prev !== e.data.status) {
            if (e.data.status === 'completed') push('completed', `${e.entityId} completed`)
            else if (e.data.status === 'cancelled') push('cancelled', `${e.entityId} cancelled`)
            else if (e.data.status === 'accepted') push('assigned', `${e.entityId} assigned to ${e.data.provider?.name ?? 'a provider'}`)
          } else if (!prev && e.data.version <= 1) push('new', `New request ${e.entityId}`)
          prevStatus.current.set(e.entityId, e.data.status)
        }
        if (e.type === 'alert') push('anomaly', e.data.text)
        else if (e.type === 'provider.updated') {
          client.setQueryData<{ data: Provider[] }>(['providers'], (old) =>
            old && { data: old.data.map((p) => (p.id === e.entityId ? pickNewer(p, e.data) : p)) })
        } else {
          client.setQueryData<{ data: ServiceRequest }>(['requests', 'detail', e.entityId], (old) =>
            old && { data: pickNewer(old.data, e.data) })
          throttle ??= setTimeout(() => { throttle = undefined; void resync(['requests']) }, 500)
        }
      })
    }
    const offline = () => { close(); setState('offline') }
    const visible = () => {
      if (document.visibilityState !== 'visible' || stopped) return
      void resync(['requests']); void resync(['providers'])
    }
    const epochMismatch = (e: Event) => {
      const next = (e as CustomEvent<string>).detail
      epoch = next; setKnownEpoch(next)
      void client.resetQueries({ queryKey: ['requests'] })
      void client.resetQueries({ queryKey: ['providers'] })
    }
    const journalChanged = () => { connect(); void resync(['requests']); void resync(['providers'])
      void client.invalidateQueries({ queryKey: ['audit'] }); void client.invalidateQueries({ queryKey: ['track'] }) }
    let bc: BroadcastChannel | undefined
    try { bc = new BroadcastChannel('ops-journal'); bc.onmessage = journalChanged } catch {}
    addEventListener('ops-journal-changed', journalChanged)
    addEventListener('ops-epoch-mismatch', epochMismatch)
    addEventListener('offline', offline)
    addEventListener('online', connect)
    document.addEventListener('visibilitychange', visible)
    connect()
    return () => {
      stopped = true
      close()
      clearTimeout(throttle)
      bc?.close(); removeEventListener('ops-journal-changed', journalChanged)
      removeEventListener('ops-epoch-mismatch', epochMismatch)
      removeEventListener('offline', offline)
      removeEventListener('online', connect)
      document.removeEventListener('visibilitychange', visible)
    }
  }, [client, push])

  useEffect(() => {
    const onManual = (e: Event) => push('assigned', String((e as CustomEvent<string>).detail))
    addEventListener('ops-manual-action', onManual)
    return () => removeEventListener('ops-manual-action', onManual)
  }, [push])
  useEffect(() => {
    const t = setInterval(() => {
      const providers = client.getQueryData<{ data: Provider[] }>(['providers'])?.data ?? []
      for (const p of providers) {
        const stale = Date.now() - Date.parse(p.lastLocationAt) > 15_000
        if (stale && !staleNotified.current.has(p.id)) { staleNotified.current.add(p.id); push('stale', `${p.name} location is stale`) }
        if (!stale && staleNotified.current.has(p.id)) { staleNotified.current.delete(p.id); push('recovered', `${p.name} is back online`) }
      }
    }, 8000)
    return () => clearInterval(t)
  }, [client, push])

  const notifications: Notifications = {
    items, unread: items.filter((n) => !n.read).length, latest: items[0] ?? null, markAllRead,
  }
  return (
    <NotificationsContext.Provider value={notifications}>
    <LiveContext.Provider value={state}>
      <p role="status" className="sr-only">Connection: {state}</p>
      {children}
    </LiveContext.Provider>
    </NotificationsContext.Provider>
  )
}
