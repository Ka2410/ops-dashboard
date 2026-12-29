import { NextRequest, NextResponse } from 'next/server'
import { COOKIE, cookieOptions, renewToken } from './auth'
import { HttpError } from './errors'
import { store } from './store'

export { HttpError }

export function assertOrigin(req: NextRequest) {
  const origin = req.headers.get('origin')
  if (!origin || !URL.canParse(origin) || new URL(origin).host !== req.headers.get('host'))
    throw new HttpError(403, 'BAD_ORIGIN', 'Cross-origin request rejected')
}

export function route<C>(handler: (req: NextRequest, ctx: C) => Promise<NextResponse> | NextResponse) {
  return async (req: NextRequest, ctx: C) => {
    let res: NextResponse
    try {
      res = await handler(req, ctx)
    } catch (e) {
      if (!(e instanceof HttpError)) console.error(e)
      const err = e instanceof HttpError ? e : new HttpError(500, 'INTERNAL', 'Something went wrong')
      res = NextResponse.json({ error: { code: err.code, message: err.message } }, { status: err.status })
    }
    // Sliding renewal: re-issue the signed session cookie on authenticated
    // API use, unless the handler already set/cleared it (login/logout).
    if (!res.headers.get('set-cookie')?.includes(`${COOKIE}=`)) {
      const renewed = renewToken(req.cookies.get(COOKIE)?.value)
      if (renewed) res.cookies.set(COOKIE, renewed, cookieOptions())
    }
    res.headers.set('x-store-epoch', store().epoch)
    if (!res.headers.has('cache-control')) res.headers.set('cache-control', 'no-store')
    return res
  }
}
