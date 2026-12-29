'use client'
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { type ColumnDef, flexRender, rowPaginationFeature, rowSortingFeature, tableFeatures, useTable } from '@tanstack/react-table'
import Link from 'next/link'
import { useSearchParams } from 'next/navigation'
import { useEffect, useRef } from 'react'
import { api } from '@/lib/api'
import { type RequestStatus, type ServiceRequest, STATUSES } from '@/shared/types'

const features = tableFeatures({ rowSortingFeature, rowPaginationFeature })
const date = (v: string) => new Date(v).toLocaleString('en-GB')
const columns: ColumnDef<typeof features, ServiceRequest>[] = [
  { accessorKey: 'id', header: 'ID', enableSorting: false, cell: (c) => <Link className="underline" href={`/requests/${c.row.original.id}`}>{c.row.original.id}</Link> },
  { accessorKey: 'customerName', header: 'Customer' },
  { id: 'provider', header: 'Provider', enableSorting: false, accessorFn: (r) => r.provider?.name ?? '—' },
  { accessorKey: 'status', header: 'Status' },
  { accessorKey: 'createdAt', header: 'Created', cell: (c) => date(c.row.original.createdAt) },
  { accessorKey: 'updatedAt', header: 'Updated', cell: (c) => date(c.row.original.updatedAt) },
]
type List = { data: ServiceRequest[]; meta: { total: number; totalPages: number } }
const NONE: ServiceRequest[] = []

function setParams(changes: Record<string, string>) {
  const p = new URLSearchParams(location.search)
  if (!('page' in changes)) p.delete('page')
  for (const [k, v] of Object.entries(changes)) if (v) p.set(k, v); else p.delete(k)
  history.replaceState(null, '', `?${p}`)
}

export function Dashboard() {
  const params = useSearchParams()
  const page = Number(params.get('page')) || 1
  const sorting = [{ id: params.get('sort') ?? 'createdAt', desc: params.get('order') !== 'asc' }]
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  useEffect(() => () => clearTimeout(timer.current), [])

  const counts = useQuery({
    queryKey: ['requests', 'summary'],
    queryFn: () => api<{ data: Record<RequestStatus, number> }>('/api/requests/summary'),
  })
  const list = useQuery({
    queryKey: ['requests', 'list', params.toString()],
    queryFn: () => api<List>(`/api/requests?${params}`),
    placeholderData: keepPreviousData,
  })
  const totalPages = list.data?.meta.totalPages
  useEffect(() => {
    if (!list.isPlaceholderData && totalPages && page > totalPages) setParams({ page: String(totalPages) })
  }, [page, totalPages, list.isPlaceholderData])

  const table = useTable({
    features, columns, data: list.data?.data ?? NONE, rowCount: list.data?.meta.total,
    manualSorting: true, manualPagination: true, enableSortingRemoval: false,
    state: { sorting, pagination: { pageIndex: page - 1, pageSize: 10 } },
    onSortingChange: (u) => {
      const [s] = typeof u === 'function' ? u(sorting) : u
      if (s) setParams({ sort: s.id, order: s.desc ? 'desc' : 'asc' })
    },
  })
  const retry = () => { list.refetch(); counts.refetch() }

  return (
    <div className="flex flex-col gap-4">
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {STATUSES.map((s) => (
          <button key={s} onClick={() => setParams({ status: s })} aria-pressed={params.get('status') === s}
            className="rounded border p-3 text-left capitalize aria-pressed:border-blue-600">
            {s}<span className="block text-2xl">{counts.data?.data[s] ?? '…'}</span>
          </button>
        ))}
      </div>
      <div className="flex flex-wrap gap-2">
        <input aria-label="Search requests" placeholder="Search ID, customer, provider" defaultValue={params.get('q') ?? ''}
          className="grow rounded border p-2" maxLength={100}
          onChange={(e) => {
            const q = e.target.value
            clearTimeout(timer.current)
            timer.current = setTimeout(() => setParams({ q }), 300)
          }} />
        <select aria-label="Status" value={params.get('status') ?? ''} onChange={(e) => setParams({ status: e.target.value })} className="rounded border p-2">
          <option value="">All statuses</option>
          {STATUSES.map((s) => <option key={s}>{s}</option>)}
        </select>
      </div>
      {(list.isError || counts.isError) && <p role="alert">Could not load data. <button className="underline" onClick={retry}>Retry</button></p>}
      {list.isPending && <p role="status">Loading…</p>}
      {list.data?.data.length === 0 && <p>No matching requests.</p>}
      <div className="overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead>{table.getHeaderGroups().map((g) => (
            <tr key={g.id}>{g.headers.map((h) => {
              const dir = h.column.getIsSorted()
              const label = flexRender(h.column.columnDef.header, h.getContext())
              return (
                <th key={h.id} className="p-2" aria-sort={dir ? (dir === 'asc' ? 'ascending' : 'descending') : undefined}>
                  {h.column.getCanSort()
                    ? <button onClick={h.column.getToggleSortingHandler()}>{label} {dir === 'asc' ? '↑' : dir === 'desc' ? '↓' : '↕'}</button>
                    : label}
                </th>
              )
            })}</tr>
          ))}</thead>
          <tbody>{table.getRowModel().rows.map((row) => (
            <tr key={row.id} className="border-t">{row.getAllCells().map((c) => (
              <td key={c.id} className="p-2">{flexRender(c.column.columnDef.cell, c.getContext())}</td>
            ))}</tr>
          ))}</tbody>
        </table>
      </div>
      <nav className="flex gap-3" aria-label="Pagination">
        <button className="underline disabled:opacity-40" disabled={page <= 1} onClick={() => setParams({ page: String(page - 1) })}>Previous</button>
        <span>Page {page} of {totalPages ?? '…'}</span>
        <button className="underline disabled:opacity-40" disabled={!totalPages || page >= totalPages} onClick={() => setParams({ page: String(page + 1) })}>Next</button>
      </nav>
    </div>
  )
}
