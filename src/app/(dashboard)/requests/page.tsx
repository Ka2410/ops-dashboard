import { Suspense } from 'react'
import { Dashboard } from '@/features/requests/Dashboard'
export default function Page() {
  return <Suspense fallback={<div role="status" aria-label="Loading requests" className="flex flex-col gap-3 p-5">{[0,1,2].map((i)=>(<div key={i} className="rounded-[20px] border border-(--border) bg-(--card) p-4"><div className="skeleton h-4 w-40 rounded-full" /><div className="skeleton mt-3 h-3.5 w-full rounded-full" /></div>))}</div>}><Dashboard view="table" /></Suspense>
}
