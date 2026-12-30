'use client'
import { type ColumnDef, rowPaginationFeature, rowSortingFeature, tableFeatures } from '@tanstack/react-table'
import Link from 'next/link'
import { StatusBadge, fmtDate } from '@/features/ui/shared'
import { type ServiceRequest } from '@/shared/types'

export const tableFeaturesConfig = tableFeatures({ rowSortingFeature, rowPaginationFeature })
export type RequestList = { data: ServiceRequest[]; meta: { total: number; totalPages: number; snapshotTick?: number } }
export const NO_REQUESTS: ServiceRequest[] = []
export type Toast = { id: number; text: string; ok: boolean }
export type MutationLike = { isPending: boolean; error: Error | null; reset: () => void; mutate: (id: string) => void }

export const requestColumns: ColumnDef<typeof tableFeaturesConfig, ServiceRequest>[] = [
  { accessorKey: 'id', header: 'ID', enableSorting: false,
    cell: (c) => <Link className="inline-flex min-h-11 items-center font-semibold text-(--accent) hover:underline"
      onClick={() => { try { sessionStorage.setItem('ops-selected', JSON.stringify(c.row.original)) } catch {} }}
      href={`/?selected=${encodeURIComponent(c.row.original.id)}`}>{c.row.original.id}</Link> },
  { accessorKey: 'customerName', header: 'Customer' },
  { id: 'provider', header: 'Provider', enableSorting: false, accessorFn: (r) => r.provider?.name ?? '—' },
  { accessorKey: 'status', header: 'Status', cell: (c) => <StatusBadge status={c.row.original.status} /> },
  { accessorKey: 'createdAt', header: 'Created', cell: (c) => fmtDate(c.row.original.createdAt) },
  { accessorKey: 'updatedAt', header: 'Updated', cell: (c) => fmtDate(c.row.original.updatedAt) },
]

export function setParams(changes: Record<string, string>) {
  const p = new URLSearchParams(location.search)
  if (!('page' in changes)) p.delete('page')
  for (const [k, v] of Object.entries(changes)) if (v) p.set(k, v); else p.delete(k)
  history.replaceState(null, '', `?${p}`)
}
