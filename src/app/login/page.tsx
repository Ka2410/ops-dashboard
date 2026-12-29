import { cookies } from 'next/headers'
import { redirect } from 'next/navigation'
import { LoginForm } from '@/features/auth/LoginForm'
import { COOKIE, userFromId } from '@/server/auth'
export default async function Page({ searchParams }: { searchParams: Promise<{ next?: string; reason?: string }> }) {
  const { next = '/', reason } = await searchParams
  const safeNext = next.startsWith('/') && !next.startsWith('//') ? next : '/'
  if (userFromId((await cookies()).get(COOKIE)?.value)) redirect(safeNext)
  return <main><LoginForm next={safeNext} expired={reason === 'expired'} /></main>
}
