import { NextResponse } from 'next/server'
import { requireUser } from '@/server/auth'
import { route } from '@/server/http'
import { applyJournalAction } from '@/server/requests'
import { buildWorld, TICK_MS, worldClock } from '@/server/simulator'
import { worldContext, type Store } from '@/server/store'
import type { LiveEvent } from '@/shared/types'

/**
 * SSE by snapshot diff: each tick the deterministic world is rebuilt and
 * changed entities are emitted. No per-instance simulator, so the stream
 * can never disagree with REST responses from other instances.
 */
export const GET = route((req) => {
  requireUser(req)
  const ctx = worldContext.getStore()!
  let stop = () => {}
  const stream = new ReadableStream({
    start(controller) {
      let closed = false
      const send = (name: string, data: unknown) => {
        if (!closed) controller.enqueue(new TextEncoder().encode(`event: ${name}\ndata: ${JSON.stringify(data)}\n\n`))
      }
      let last: Store = ctx.store
      let lastTick = ctx.tick
      const diff = () => {
        try { requireUser(req) } catch { stop(); return }
        const { anchorMs, tick } = worldClock()
        if (tick === lastTick && anchorMs === ctx.anchorMs) { send('ping', {}); return }
        const world = buildWorld(anchorMs, tick, ctx.journal, applyJournalAction)
        if (anchorMs !== ctx.anchorMs) send('hello', { epoch: world.epoch })
        const emit = (type: 'request.updated' | 'provider.updated', entity: { id: string; version: number }) => {
          const event = {
            eventId: `${world.epoch}:${tick}:${entity.id}:${entity.version}`,
            epoch: world.epoch, occurredAt: new Date(world.nowMs).toISOString(),
            type, entityId: entity.id, version: entity.version, data: entity,
          } as LiveEvent
          send('update', event)
        }
        for (const r of world.requests.values())
          if (last.requests.get(r.id)?.version !== r.version) emit('request.updated', r)
        for (const p of world.providers.values())
          if (last.providers.get(p.id)?.version !== p.version) emit('provider.updated', p)
        last = world; lastTick = tick
        send('ping', {})
      }
      const timer = setInterval(diff, TICK_MS)
      stop = () => {
        if (closed) return
        closed = true
        clearInterval(timer)
        try { controller.close() } catch {}
      }
      req.signal.addEventListener('abort', () => stop())
      send('hello', { epoch: ctx.store.epoch })
    },
    cancel() { stop() },
  })
  return new NextResponse(stream, { headers: { 'content-type': 'text/event-stream', 'cache-control': 'no-cache, no-transform' } })
})
