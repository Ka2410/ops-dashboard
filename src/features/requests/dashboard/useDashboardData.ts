'use client'
import { keepPreviousData, useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query'
import { useEffect, useMemo, useState, type RefObject } from 'react'
import { mergeList } from '@/features/live/merge'
import { api } from '@/lib/api'
import { type Provider, type RequestStatus, type Role, type ServiceRequest } from '@/shared/types'
import { NO_REQUESTS as NONE, setParams, type RequestList as List } from './shared'

type Args = {
  view: 'board' | 'table'; page: number; query: string; statusFilter: string
  sorting: { id: string; desc: boolean }[]; listParams: URLSearchParams
  selectedId: string | null; setSelectedId: (id: string | null) => void
  pushToast: (text: string, ok?: boolean) => void
  dialog: RefObject<HTMLDialogElement | null>; selectedProvider: Provider | null
}

function shareList(old: unknown, next: unknown) {
  const o = old as List | undefined, n = next as List
  const data = mergeList(o?.data, n.data)
  if (o && o.meta.total === n.meta.total && o.meta.totalPages === n.meta.totalPages &&
    o.data.length === data.length && o.data.every((r, i) => r === data[i])) return o
  return { ...n, data }
}

/** One immediate source of truth: write a mutation response into every
 *  list/detail/summary cache synchronously, so list and details can never
 *  disagree; the success toast fires only after this update. */
export function applyEntityToCaches(client: QueryClient, entity: ServiceRequest, fromStatus: RequestStatus, statusFilter: string) {
  const patchList = (old: List | undefined) => {
    if (!old) return old
    if (!old.data.some((r) => r.id === entity.id)) return old
    if (statusFilter && entity.status !== statusFilter)
      return { ...old, data: old.data.filter((r) => r.id !== entity.id),
        meta: { ...old.meta, total: Math.max(0, old.meta.total - 1) } }
    return { ...old, data: old.data.map((r) => (r.id === entity.id ? entity : r)) }
  }
  client.setQueriesData<List>({ queryKey: ['requests', 'board'] }, patchList)
  client.setQueriesData<List>({ queryKey: ['requests', 'list'] }, patchList)
  client.setQueryData(['requests', 'one', entity.id], { data: entity })
  client.setQueryData(['requests', 'detail', entity.id], { data: entity })
  if (fromStatus !== entity.status)
    client.setQueriesData<{ data: Record<string, number> }>({ queryKey: ['requests', 'summary'] }, (old) =>
      old && { data: { ...old.data,
        [fromStatus]: Math.max(0, (old.data[fromStatus] ?? 0) - 1),
        [entity.status]: (old.data[entity.status] ?? 0) + 1 } })
  try { sessionStorage.setItem('ops-selected', JSON.stringify(entity)) } catch {}
}

export function useDashboardData({ view, page, query, statusFilter, sorting, listParams, selectedId, setSelectedId, pushToast, dialog, selectedProvider }: Args) {
  const client = useQueryClient()
  const me = useQuery({ queryKey: ['me'], queryFn: () => api<{ data: { role: Role } }>('/api/auth/me') })
  const [snapshotTick, setSnapshotTick] = useState<number | null>(null)
  const snapshotKey = `${query}|${statusFilter}|${sorting.map((x) => x.id + x.desc).join(',')}|${view}`
  const [pinnedKey, setPinnedKey] = useState(snapshotKey)
  if (pinnedKey !== snapshotKey) { setPinnedKey(snapshotKey); setSnapshotTick(null) }
  const counts = useQuery({
    queryKey: ['requests', 'summary', view === 'table' ? snapshotTick : null],
    queryFn: () => api<{ data: Record<RequestStatus, number> & { slaBreaches: number; deliveriesToday: number; avgWaitingMinutes: number; slaCompliancePct: number; availableProviders: number; busyProviders: number } }>(
      `/api/requests/summary${view === 'table' && snapshotTick !== null ? `?snapshotTick=${snapshotTick}` : ''}`),
  })
  const boardParams = new URLSearchParams({ pageSize: '30', sort: statusFilter === 'pending' ? 'priority' : 'createdAt', order: 'desc' })
  if (query) boardParams.set('q', query)
  if (statusFilter) boardParams.set('status', statusFilter)
  const board = useQuery({
    queryKey: ['requests', 'board', query, statusFilter],
    queryFn: () => api<List>(`/api/requests?${boardParams}`),
    placeholderData: keepPreviousData,
    structuralSharing: shareList,
    enabled: view === 'board',
  })
  // Freeze the table's world while paging: first page pins a snapshot tick,
  // Next/Previous read that exact world — no repeated/skipped rows, stable
  // total pages. Changing search/filter/sort (or leaving the table) re-pins.
  const frozenParams = new URLSearchParams(listParams)
  if (snapshotTick !== null) frozenParams.set('snapshotTick', String(snapshotTick))
  const list = useQuery({
    queryKey: ['requests', 'list', frozenParams.toString()],
    queryFn: () => api<List>(`/api/requests?${frozenParams}`),
    // Keep previous rows only for same-page refreshes; flashing page 1
    // rows on page 2 reads as duplicated/wrong data.
    placeholderData: (prev, prevQuery) => {
      const prevKey = String(prevQuery?.queryKey?.[2] ?? '')
      return new URLSearchParams(prevKey).get('page') === String(page) ? prev : undefined
    },
    structuralSharing: shareList,
    enabled: view === 'table',
  })
  const pinTick = list.data?.meta.snapshotTick
  if (view === 'table' && snapshotTick === null && typeof pinTick === 'number' && !list.isPlaceholderData)
    setSnapshotTick(pinTick)
  const providers = useQuery({
    queryKey: ['providers'],
    queryFn: () => api<{ data: Provider[] }>('/api/providers'),
    structuralSharing: (old, next) => ({
      data: mergeList((old as { data: Provider[] } | undefined)?.data, (next as { data: Provider[] }).data),
    }),
  })
  const totalPages = list.data?.meta.totalPages
  useEffect(() => {
    if (!list.isPlaceholderData && totalPages && page > totalPages) setParams({ page: String(totalPages) })
  }, [page, totalPages, list.isPlaceholderData])

  const boardRows = board.data?.data ?? NONE
  const cachedSelected = useMemo<ServiceRequest | null>(() => {
    if (!selectedId) return null
    try { const raw = sessionStorage.getItem('ops-selected'); const r = raw ? JSON.parse(raw) as ServiceRequest : null
      return r?.id === selectedId ? r : null } catch { return null }
  }, [selectedId])
  const selectedQuery = useQuery({
    queryKey: ['requests', 'one', selectedId],
    queryFn: () => api<{ data: ServiceRequest }>(`/api/requests/${selectedId}`),
    enabled: !!selectedId && view === 'board',
    retry: 2,
  })
  useEffect(() => {
    const known = boardRows.some((r) => r.id === selectedId) || !!cachedSelected
    if (selectedQuery.isError && !known) {
      // one-shot cleanup of a bad ?selected= id, driven by the query result
      pushToast(`Request ${selectedId} was not found`, false)
      setSelectedId(null)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedQuery.isError])
  const selected = useMemo(
    () => boardRows.find((r) => r.id === selectedId) ?? list.data?.data.find((r) => r.id === selectedId) ?? selectedQuery.data?.data ?? cachedSelected,
    [boardRows, list.data, selectedId, selectedQuery.data, cachedSelected],
  )
  const liveProvider = selectedProvider
    ? providers.data?.data.find((p) => p.id === selectedProvider.id) ?? selectedProvider
    : null
  const isAdmin = me.data?.data.role === 'admin'
  const isViewer = me.data?.data.role === 'viewer'

  // No auto-select: opens on overview; details only after a user click.


  const applyEntity = (entity: ServiceRequest, fromStatus: RequestStatus) =>
    applyEntityToCaches(client, entity, fromStatus, statusFilter)
  const settle = () => {
    void client.invalidateQueries({ queryKey: ['requests'] })
    void client.invalidateQueries({ queryKey: ['providers'] })
    void client.invalidateQueries({ queryKey: ['audit'] })
    void client.invalidateQueries({ queryKey: ['track'] })
  }

  const cancel = useMutation({
    mutationFn: async (id: string) => {
      const res = await api<{ data: ServiceRequest }>(`/api/requests/${id}/cancel`, { method: 'POST' })
      if (res.data.status !== 'cancelled') throw new Error(`${id} was not cancelled — it is ${res.data.status} now.`)
      return res
    },
    onSuccess: (res, id) => { applyEntity(res.data, 'pending'); dialog.current?.close()
      pushToast(`${id} cancelled`); dispatchEvent(new CustomEvent('ops-manual-action', { detail: `${id} cancelled` })) },
    onError: () => { dialog.current?.close() }, // inline alert in DetailsPanel is the one error surface
    onSettled: settle,
  })

  const assign = useMutation({
    mutationFn: async (id: string) => {
      const res = await api<{ data: ServiceRequest }>(`/api/requests/${id}/assign-nearest`, { method: 'POST' })
      if (res.data.status !== 'accepted' || !res.data.provider)
        throw new Error(`${id} was not assigned — it is still ${res.data.status}. No courier was free; auto-dispatch assigns it when one finishes.`)
      return res
    },
    onSuccess: (res) => { applyEntity(res.data, 'pending')
      const t = res.data.batchStop === 2 ? `${res.data.id} assigned to ${res.data.provider?.name} as stop 2 (busy courier, after current trip)` : `${res.data.id} assigned to ${res.data.provider?.name ?? 'nearest provider'}`; pushToast(t); dispatchEvent(new CustomEvent('ops-manual-action', { detail: t })) },
    onError: () => {}, // inline alert in DetailsPanel
    onSettled: settle,
  })

  const reassign = useMutation({
    mutationFn: async (id: string) => {
      const res = await api<{ data: ServiceRequest }>(`/api/requests/${id}/reassign`, { method: 'POST' })
      if (res.data.status !== 'accepted' || !res.data.provider)
        throw new Error(`${id} was not transferred — it is ${res.data.status} now.`)
      return res
    },
    onSuccess: (res) => { applyEntity(res.data, 'accepted')
      const t = `${res.data.id} transferred to ${res.data.provider?.name ?? 'replacement courier'}`; pushToast(t); dispatchEvent(new CustomEvent('ops-manual-action', { detail: t })) },
    onError: () => {}, // inline alert in DetailsPanel
    onSettled: settle,
  })

  const exportCsv = async () => {
    const params = new URLSearchParams({ pageSize: '50', sort: sorting[0].id, order: sorting[0].desc ? 'desc' : 'asc' })
    if (query) params.set('q', query)
    if (statusFilter) params.set('status', statusFilter)
    try {
      const first = await api<List>(`/api/requests?${params}`)
      const data = [...first.data]
      for (let p = 2; p <= first.meta.totalPages; p++) {
        params.set('page', String(p))
        data.push(...(await api<List>(`/api/requests?${params}`)).data)
      }
      const esc = (v: string) => `"${v.replace(/"/g, '""')}"`
      const csv = [['ID','Customer','Provider','Status','Created','Updated'].join(','),
        ...data.map((r) => [r.id, r.customerName, r.provider?.name ?? '', r.status, r.createdAt, r.updatedAt].map(esc).join(','))].join('\n')
      const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }))
      const a = document.createElement('a'); a.href = url; a.download = 'requests.csv'; a.click()
      URL.revokeObjectURL(url)
      pushToast(`Exported ${data.length} requests to CSV`)
    } catch (e) { pushToast(e instanceof Error ? e.message : 'Export failed', false) }
  }
  const retry = () => { list.refetch(); counts.refetch(); board.refetch(); providers.refetch() }
  return { me, counts, board, list, providers, totalPages, boardRows, selected, liveProvider, isAdmin, isViewer, cancel, assign, reassign, exportCsv, retry }
}
