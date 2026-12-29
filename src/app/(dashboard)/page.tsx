import { Suspense } from 'react'
import { Dashboard } from '@/features/requests/Dashboard'
export default function Page() {
  return <Suspense fallback={<p>Loading…</p>}><Dashboard /></Suspense>
}
