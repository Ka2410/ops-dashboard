import { Suspense } from 'react'
import { Dashboard } from '@/features/requests/Dashboard'
export default function Page() {
  return <Suspense fallback={<p className="p-6 text-sm">Loading…</p>}><Dashboard view="table" /></Suspense>
}
