import { LoginForm } from '@/features/auth/LoginForm'
export default async function Page({ searchParams }: { searchParams: Promise<{ next?: string; reason?: string }> }) {
  const { next = '/', reason } = await searchParams
  return <main><LoginForm next={next} expired={reason === 'expired'} /></main>
}
