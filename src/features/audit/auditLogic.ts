import type { AuditEntry } from '@/shared/types'

export const AUDIT_TYPES = ['all', 'assign', 'cancel', 'reassign', 'stale', 'create', 'batch'] as const
export type AuditTypeFilter = (typeof AUDIT_TYPES)[number]
export type AuditFilters = {
  q: string
  type: AuditTypeFilter
  actor: string // 'all' | actor value
  driver: string // 'all' | provider name
  windowMinutes: number // 0 = whole window
}

export const EMPTY_FILTERS: AuditFilters = { q: '', type: 'all', actor: 'all', driver: 'all', windowMinutes: 0 }

export function auditSummary(entries: AuditEntry[]) {
  const count = (action: string) => entries.filter((e) => e.action === action).length
  return {
    total: entries.length,
    assigns: count('assign') + count('batch'),
    cancels: count('cancel'),
    reassigns: count('reassign'),
    stale: count('stale') + entries.filter((e) => e.action === 'reassign' && /stale/i.test(e.detail)).length,
    lastAt: entries[0]?.at ?? null,
  }
}

export function filterAudit(entries: AuditEntry[], f: AuditFilters, nowMs: number): AuditEntry[] {
  const needle = f.q.trim().toLowerCase()
  const cutoff = f.windowMinutes > 0 ? nowMs - f.windowMinutes * 60_000 : -Infinity
  return entries.filter((e) => {
    if (f.type !== 'all' && e.action !== f.type) return false
    if (f.actor !== 'all' && e.actor !== f.actor) return false
    if (f.driver !== 'all' && e.meta?.providerName !== f.driver && e.meta?.fromProviderName !== f.driver) return false
    if (Date.parse(e.at) < cutoff) return false
    if (!needle) return true
    const hay = [e.entityId, e.detail, e.actor, e.action, e.meta?.providerName ?? '', e.meta?.fromProviderName ?? '',
      e.meta?.customerName ?? '', e.meta?.requestId ?? ''].join(' ').toLowerCase()
    return hay.includes(needle)
  })
}

export type AuditHourGroup = { key: string; label: string; entries: AuditEntry[] }

/** Timeline grouped by clock hour, newest hour first, events newest first. */
export function groupByHour(entries: AuditEntry[]): AuditHourGroup[] {
  const groups = new Map<string, AuditEntry[]>()
  for (const e of entries) {
    const d = new Date(e.at)
    const key = `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}-${d.getHours()}`
    groups.set(key, [...(groups.get(key) ?? []), e])
  }
  return [...groups.entries()]
    .sort((a, b) => Date.parse(b[1][0].at) - Date.parse(a[1][0].at))
    .map(([key, list]) => {
      const d = new Date(list[0].at)
      const label = d.toLocaleString('en-GB', { weekday: 'short', day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })
        .replace(/:\d{2}$/, ':00')
      return { key, label, entries: list }
    })
}

const csvCell = (v: string | number | undefined) => `"${String(v ?? '').replaceAll('"', '""')}"`

export function auditCsv(entries: AuditEntry[]): string {
  const head = ['time', 'action', 'entity', 'actor', 'driver', 'from_driver', 'customer', 'before', 'after', 'score', 'reason', 'detail']
  const rows = entries.map((e) => [
    e.at, e.action, e.entityId, e.actor, e.meta?.providerName, e.meta?.fromProviderName,
    e.meta?.customerName, e.meta?.before, e.meta?.after, e.meta?.score, e.meta?.reason, e.detail,
  ].map(csvCell).join(','))
  return [head.join(','), ...rows].join('\n')
}

/** Request id an event links to, when it has one. */
export function auditRequestId(e: AuditEntry): string | null {
  if (e.meta?.requestId) return e.meta.requestId
  return e.entityId.startsWith('REQ-') ? e.entityId : null
}
