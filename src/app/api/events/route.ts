import { NextResponse } from 'next/server'
import { requireUser } from '@/server/auth'
import { subscribe } from '@/server/bus'
import { route } from '@/server/http'
import { startSimulator } from '@/server/simulator'
import { store } from '@/server/store'

export const GET = route((req) => {
  requireUser(req)
  startSimulator()
  let stop = () => {}
  const stream = new ReadableStream({
    start(controller) {
      let closed = false
      const send = (name: string, data: unknown) => {
        if (!closed) controller.enqueue(new TextEncoder().encode(`event: ${name}\ndata: ${JSON.stringify(data)}\n\n`))
      }
      const unsubscribe = subscribe((e) => send('update', e))
      const ping = setInterval(() => {
        try { requireUser(req); send('ping', {}) } catch { stop() } // close when the session expires
      }, 10_000)
      stop = () => {
        if (closed) return
        closed = true
        unsubscribe()
        clearInterval(ping)
        try { controller.close() } catch {}
      }
      req.signal.addEventListener('abort', () => stop())
      send('hello', { epoch: store().epoch })
    },
    cancel() { stop() },
  })
  return new NextResponse(stream, { headers: { 'content-type': 'text/event-stream', 'cache-control': 'no-cache, no-transform' } })
})
