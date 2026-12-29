'use client'
import { useQueryClient } from '@tanstack/react-query'
import { createContext, useContext, useEffect, useState } from 'react'
import type { LiveEvent, Provider, ServiceRequest } from '@/shared/types'
import { createDeduper, pickNewer } from './merge'

export type LiveState = 'connecting' | 'live' | 'reconnecting' | 'offline'
type State = LiveState
const LiveContext = createContext<LiveState>('connecting')
export const useLiveState = () => useContext(LiveContext)

export function LiveProvider({ children }: { children: React.ReactNode }) {
  const client = useQueryClient()
  const [state, setState] = useState<State>('connecting')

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
      const res = await fetch('/api/auth/me').catch(() => null)
      if (stopped) return
      if (res?.status === 401) return location.assign('/login?reason=expired')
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
        epoch = next
        attempts = 0
        setState('live')
        alive()
        void resync(['requests'])
        void resync(['providers'])
      })
      source.addEventListener('update', (m) => {
        alive()
        const e: LiveEvent = JSON.parse(m.data)
        if (!fresh(e.eventId)) return
        if (e.type === 'provider.updated') {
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
    addEventListener('offline', offline)
    addEventListener('online', connect)
    connect()
    return () => {
      stopped = true
      close()
      clearTimeout(throttle)
      removeEventListener('offline', offline)
      removeEventListener('online', connect)
    }
  }, [client])

  return (
    <LiveContext.Provider value={state}>
      <p role="status" className="sr-only">Connection: {state}</p>
      {children}
    </LiveContext.Provider>
  )
}
