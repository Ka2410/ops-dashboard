import { NextRequest, NextResponse } from 'next/server'
// optimistic redirect only; real checks live in the layout and route handlers
export function proxy(req: NextRequest) {
  if (req.cookies.has('session')) return NextResponse.next()
  const url = new URL('/login', req.url)
  url.searchParams.set('next', req.nextUrl.pathname + req.nextUrl.search)
  return NextResponse.redirect(url)
}
export const config = { matcher: ['/', '/map', '/requests/:path*', '/audit'] }
