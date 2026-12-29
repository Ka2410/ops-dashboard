import { Details } from '@/features/requests/Details'
export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  return <Details id={(await params).id} />
}
