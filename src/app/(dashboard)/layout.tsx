import { cookies } from 'next/headers'
import { redirect } from 'next/navigation'
import { LiveProvider } from '@/features/live/LiveProvider'
import { AppShell } from '@/features/ui/AppShell'
import { COOKIE, userFromId } from '@/server/auth'
export default async function Layout({ children }: { children: React.ReactNode }) {
  const user = userFromId((await cookies()).get(COOKIE)?.value)
  if (!user) redirect('/login?reason=expired')
  return (
    <LiveProvider>
      <AppShell user={{ email: user.email, role: user.role }}>{children}</AppShell>
    </LiveProvider>
  )
}
