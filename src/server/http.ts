import { NextRequest, NextResponse } from 'next/server'
import { COOKIE, cookieOptions, renewToken, signPayload, verifyPayload } from './auth'
import { HttpError } from './errors'
import { applyJournalAction } from './requests'
import { buildWorld, worldClock } from './simulator'
import { worldContext, type JournalAction } from './store'

export { HttpError }
export const JOURNAL_COOKIE = 'ops-journal'

export function assertOrigin(req: NextRequest) {
  const origin = req.headers.get('origin')
  if (!origin || !URL.canParse(origin) || new URL(origin).host !== req.headers.get('host'))
    throw new HttpError(403, 'BAD_ORIGIN', 'Cross-origin request rejected')
}

/**
 * Compact journal cookie: { a: anchorMs, x: [[tick, code, id, body?], ...] }.
 * The old verbose format (full objects + long audit details) exceeded
 * browser cookie limits, so the browser silently dropped it and manual
 * cancel/assign effects reverted on the next request — success toasts
 * for actions that never persisted. Legacy cookies are read once,
 * sanitized to this window's real manual actions, and rewritten compact.
 */
const CODE: Record<string, JournalAction['type']> = { c: 'cancel', a: 'assign', r: 'reassign', n: 'create' }
const TYPE_CODE: Record<string, string> = { cancel: 'c', assign: 'a', reassign: 'r', create: 'n' }
type Compact = { a: number; x: [number, string, string?, unknown?][] }

export function decodeJournal(raw: unknown, anchorMs: number, tick: number): JournalAction[] {
  const out: JournalAction[] = []
  const seen = new Set<string>()
  const push = (a: JournalAction) => {
    if (a.type === 'audit' || a.tick < 0 || a.tick > tick) return
    if (a.anchorMs !== undefined && a.anchorMs !== anchorMs) return
    const key = `${a.tick}:${a.type}:${a.id ?? ''}:${JSON.stringify(a.body ?? '')}`
    if (seen.has(key)) return
    seen.add(key)
    out.push({ ...a, anchorMs, actor: a.actor || 'admin@example.com' })
  }
  if (Array.isArray(raw)) { // legacy verbose journal
    for (const a of raw as JournalAction[])
      if (a && typeof a.tick === 'number' && typeof a.type === 'string') push(a)
  } else if (raw && typeof raw === 'object' && Array.isArray((raw as Compact).x)) {
    const c = raw as Compact
    if (c.a === anchorMs)
      for (const [t, code, id, body] of c.x)
        if (typeof t === 'number' && CODE[code]) push({ tick: t, type: CODE[code], id, body, actor: 'admin@example.com', anchorMs })
  }
  return out.slice(-120)
}

export function encodeJournal(journal: JournalAction[], anchorMs: number): Compact {
  return {
    a: anchorMs,
    x: journal.filter((a) => a.type !== 'audit' && a.anchorMs === anchorMs).slice(-120)
      .map((a) => (a.body !== undefined ? [a.tick, TYPE_CODE[a.type], a.id, a.body] : [a.tick, TYPE_CODE[a.type], a.id]) as Compact['x'][number]),
  }
}

/** A mutation only reports success after its journal replay, rebuilt from
 * scratch at the same tick, shows the intended effect. Otherwise the
 * operator gets an honest 409 instead of a false success toast. */
function verifyMutation(anchorMs: number, tick: number, journal: JournalAction[], added: JournalAction[]): boolean {
  if (!added.length) return true
  const world = buildWorld(anchorMs, tick, journal, applyJournalAction)
  return added.every((a) => {
    const r = a.id ? world.requests.get(a.id) : undefined
    if (a.type === 'cancel') return r?.status === 'cancelled'
    if (a.type === 'assign') { const owner = r?.provider ? world.providers.get(r.provider.id) : undefined
      return !!r && r.status !== 'pending' && !!owner &&
        (owner.activeRequestId === r.id || (owner.batchRequestIds ?? []).includes(r.id)) }
    if (a.type === 'reassign') return !!r && r.status === 'accepted' && !!r.provider
    if (a.type === 'create') return !!r
    return true
  })
}

/**
 * Every API request runs inside the deterministic world for the current
 * tick: anchor (6h window) + tick (3s steps) + the signed manual-action
 * journal cookie. Any serverless instance computes the identical state, so
 * parallel requests can no longer land in different worlds.
 */
export function route<C>(handler: (req: NextRequest, ctx: C) => Promise<NextResponse> | NextResponse) {
  return async (req: NextRequest, ctx: C) => {
    const { anchorMs, tick } = worldClock()
    const journal = decodeJournal(verifyPayload(req.cookies.get(JOURNAL_COOKIE)?.value), anchorMs, tick)
    const snapRaw = req.method === 'GET' ? req.nextUrl.searchParams.get('snapshotTick') : null
    const snapParam = snapRaw === null ? NaN : Number(snapRaw)
    const snapshotTick = Number.isInteger(snapParam) && snapParam >= 0 && snapParam <= tick ? snapParam : undefined
    const world = buildWorld(anchorMs, snapshotTick ?? tick,
      snapshotTick === undefined ? journal : journal.filter((a) => a.tick <= snapshotTick), applyJournalAction)
    const context = { store: world, journal: [...journal], dirty: false, replaying: false, tick, anchorMs, snapshotTick }
    let res: NextResponse
    try {
      res = await worldContext.run(context, () => handler(req, ctx))
    } catch (e) {
      if (!(e instanceof HttpError)) console.error(e)
      const err = e instanceof HttpError ? e : new HttpError(500, 'INTERNAL', 'Something went wrong')
      res = NextResponse.json({ error: { code: err.code, message: err.message } }, { status: err.status })
    }
    if (context.dirty && res.ok) {
      const added = context.journal.slice(journal.length)
      if (verifyMutation(anchorMs, tick, context.journal, added)) {
        res.cookies.set(JOURNAL_COOKIE, signPayload(encodeJournal(context.journal, anchorMs)), cookieOptions())
      } else {
        // Replay did not reproduce the effect: do not persist, do not
        // claim success. Cancel/assign races resolve honestly here.
        res = NextResponse.json({ error: { code: 'MUTATION_NOT_APPLIED',
          message: 'The action could not be applied to the live world — it may have just changed (for example auto-dispatch took the request). Refresh and try again.' } },
          { status: 409 })
      }
    }
    if (!res.headers.get('set-cookie')?.includes(`${COOKIE}=`)) {
      const renewed = renewToken(req.cookies.get(COOKIE)?.value)
      if (renewed) res.cookies.set(COOKIE, renewed, cookieOptions())
    }
    res.headers.set('x-store-epoch', world.epoch)
    res.headers.set('x-world-tick', String(tick))
    if (!res.headers.has('cache-control')) res.headers.set('cache-control', 'no-store')
    return res
  }
}
