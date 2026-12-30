import { describe, expect, it } from 'vitest'
import type { AuditEntry } from '@/shared/types'
import { EMPTY_FILTERS, auditCsv, auditRequestId, auditSummary, filterAudit, groupByHour } from '@/features/audit/auditLogic'
import { buildWorld } from '@/server/simulator'
import { applyJournalAction } from '@/server/requests'

const at = (h: number, m = 0) => new Date(2026, 11, 30, h, m).toISOString()
const entries: AuditEntry[] = [
  { id: 'audit-5', at: at(3, 10), actor: 'system', action: 'stale', entityId: 'PRV-10', detail: 'Adel Transport went stale', meta: { providerId: 'PRV-10', providerName: 'Adel Transport', before: 'available', after: 'stale / offline' } },
  { id: 'audit-4', at: at(3, 5), actor: 'admin@example.com', action: 'cancel', entityId: 'REQ-1040', detail: 'Cancelled pending request for Mona Adel', meta: { customerName: 'Mona Adel', before: 'pending', after: 'cancelled' } },
  { id: 'audit-3', at: at(2, 50), actor: 'system', action: 'reassign', entityId: 'REQ-1030', detail: 'Auto-reassigned REQ-1030 from stale Omar Transport to Nour Transport', meta: { providerName: 'Nour Transport', fromProviderName: 'Omar Transport', score: 42.5, reason: 'silent 45s' } },
  { id: 'audit-2', at: at(2, 20), actor: 'system', action: 'assign', entityId: 'REQ-1020', detail: 'Auto-assigned to Nour Transport — 2.0 km away', meta: { providerName: 'Nour Transport', customerName: 'Karim Laila', score: 31 } },
  { id: 'audit-1', at: at(1, 15), actor: 'admin@example.com', action: 'create', entityId: 'REQ-1010', detail: 'Created pending request for Salma Nour', meta: { customerName: 'Salma Nour' } },
]
const now = Date.parse(at(3, 20))

describe('v25 audit investigation center', () => {
  it('summary counts events, assigns, cancels, reassigns, stale alerts, last event', () => {
    expect(auditSummary(entries)).toEqual({
      total: 5, assigns: 1, cancels: 1, reassigns: 1, stale: 2, lastAt: at(3, 10),
    })
  })

  it('filters by type, actor, driver, time window and search text', () => {
    expect(filterAudit(entries, { ...EMPTY_FILTERS, type: 'assign' }, now).map((e) => e.id)).toEqual(['audit-2'])
    expect(filterAudit(entries, { ...EMPTY_FILTERS, actor: 'admin@example.com' }, now)).toHaveLength(2)
    // driver matches both the new and the previous courier
    expect(filterAudit(entries, { ...EMPTY_FILTERS, driver: 'Omar Transport' }, now).map((e) => e.id)).toEqual(['audit-3'])
    expect(filterAudit(entries, { ...EMPTY_FILTERS, driver: 'Nour Transport' }, now)).toHaveLength(2)
    expect(filterAudit(entries, { ...EMPTY_FILTERS, windowMinutes: 20 }, now).map((e) => e.id)).toEqual(['audit-5', 'audit-4'])
    expect(filterAudit(entries, { ...EMPTY_FILTERS, q: 'mona' }, now).map((e) => e.id)).toEqual(['audit-4'])
    expect(filterAudit(entries, { ...EMPTY_FILTERS, q: 'REQ-1020' }, now).map((e) => e.id)).toEqual(['audit-2'])
  })

  it('groups the timeline by hour, newest first', () => {
    const groups = groupByHour(entries)
    expect(groups.map((g) => g.entries.length)).toEqual([2, 2, 1])
    expect(groups[0].label).toContain('03:00')
    expect(groups[2].label).toContain('01:00')
  })

  it('exports filtered events as CSV with before/after, score and reason', () => {
    const csv = auditCsv(entries)
    expect(csv.split('\n')).toHaveLength(6)
    expect(csv).toContain('"pending","cancelled"')
    expect(csv).toContain('"42.5","silent 45s"')
    expect(auditCsv([{ ...entries[0], detail: 'said "hi"' }])).toContain('said ""hi""')
  })

  it('links events to requests, not to provider entities', () => {
    expect(auditRequestId(entries[1])).toBe('REQ-1040')
    expect(auditRequestId(entries[0])).toBeNull()
    expect(auditRequestId({ ...entries[0], meta: { requestId: 'REQ-1001' } })).toBe('REQ-1001')
  })

  it('world audit events carry structured meta and stale alerts', () => {
    const anchor = Math.floor(Date.now() / (6 * 3600_000)) * 6 * 3600_000
    const w = buildWorld(anchor, 400, [], applyJournalAction)
    const assigns = w.audit.filter((e) => e.action === 'assign')
    expect(assigns.length).toBeGreaterThan(0)
    expect(assigns[0].meta?.providerName).toBeTruthy()
    expect(assigns[0].meta?.before).toContain('pending')
    expect(assigns[0].meta?.after).toContain('accepted')
    expect(typeof assigns[0].meta?.score).toBe('number')
    expect(assigns[0].meta?.reason).toBeTruthy()
    // no chatter, no duplicates
    expect(w.audit.some((e) => ['login', 'logout'].includes(e.action) || e.action.startsWith('copilot'))).toBe(false)
    const keys = w.audit.map((e) => `${e.at}|${e.action}|${e.entityId}|${e.detail}`)
    expect(new Set(keys).size).toBe(keys.length)
  })
})
