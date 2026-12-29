import { cookies } from 'next/headers'
import Link from 'next/link'
import { redirect } from 'next/navigation'
import { LiveProvider } from '@/features/live/LiveProvider'
import { SignOut } from '@/features/auth/SignOut'
import { COOKIE, userFromId } from '@/server/auth'
export default async function Layout({ children }: { children: React.ReactNode }) {
  const user = userFromId((await cookies()).get(COOKIE)?.value)
  if (!user) redirect('/login?reason=expired')
  return (
    <div className="mx-auto max-w-5xl p-4">
      <header className="mb-4 flex justify-between gap-3 border-b pb-3">
        <nav className="flex gap-3"><Link href="/">Requests</Link><Link href="/map">Map</Link></nav><span>{user.email} ({user.role}) <SignOut /></span>
      </header>
      <main><LiveProvider>{children}</LiveProvider></main>
    </div>
  )
}
