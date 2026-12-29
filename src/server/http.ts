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
 * Every API request runs inside the deterministic world for the current
 * tick: anchor (UTC midnight) + tick (3s steps) + the signed manual-action
 * journal cookie. Any serverless instance computes the identical state, so
 * parallel requests can no longer land in different worlds.
 */
export function route<C>(handler: (req: NextRequest, ctx: C) => Promise<NextResponse> | NextResponse) {
  return async (req: NextRequest, ctx: C) => {
    const { anchorMs, tick } = worldClock()
    const journal = (verifyPayload<JournalAction[]>(req.cookies.get(JOURNAL_COOKIE)?.value) ?? [])
      .filter((a) => a && typeof a.tick === 'number' && a.tick >= 0)
      .slice(-24)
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
    if (context.dirty)
      res.cookies.set(JOURNAL_COOKIE, signPayload(context.journal.slice(-24)), cookieOptions())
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
