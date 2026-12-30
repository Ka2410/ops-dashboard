import { QueryClient } from '@tanstack/react-query'
import { describe, expect, it, vi } from 'vitest'
import { applyEntityToCaches } from '@/features/requests/dashboard/useDashboardData'
import { performSignOut } from '@/features/auth/SignOut'
import type { ServiceRequest } from '@/shared/types'

const req = (id: string, status: ServiceRequest['status']): ServiceRequest => ({
  id, customerName: 'Test', pickup: { lat: 30.05, lng: 31.25 }, destination: { lat: 30.1, lng: 31.3 },
  status, createdAt: '2026-12-30T00:00:00.000Z', updatedAt: '2026-12-30T00:00:00.000Z',
  version: 1, zone: 'Central', priceEgp: 100, outOfZone: false,
} as ServiceRequest)

describe('immediate state sync (toast only after this)', () => {
  it('cancel removes the row from a pending-filtered board and updates summary at once', () => {
    const client = new QueryClient()
    client.setQueryData(['requests', 'board', 'pending', ''], { data: [req('REQ-1', 'pending'), req('REQ-2', 'pending')], meta: { total: 2 } })
    client.setQueryData(['requests', 'summary', null], { data: { pending: 2, accepted: 0, completed: 0, cancelled: 0 } })
    applyEntityToCaches(client, req('REQ-1', 'cancelled'), 'pending', 'pending')
    const board = client.getQueryData<{ data: ServiceRequest[]; meta: { total: number } }>(['requests', 'board', 'pending', ''])!
    expect(board.data.map((r) => r.id)).toEqual(['REQ-2'])
    expect(board.meta.total).toBe(1)
    const summary = client.getQueryData<{ data: Record<string, number> }>(['requests', 'summary', null])!
    expect(summary.data.pending).toBe(1)
    expect(summary.data.cancelled).toBe(1)
  })

  it('assign updates the row in place on an unfiltered board', () => {
    const client = new QueryClient()
    client.setQueryData(['requests', 'board', '', ''], { data: [req('REQ-1', 'pending')], meta: { total: 1 } })
    applyEntityToCaches(client, req('REQ-1', 'accepted'), 'pending', '')
    const board = client.getQueryData<{ data: ServiceRequest[] }>(['requests', 'board', '', ''])!
    expect(board.data[0].status).toBe('accepted')
  })
})

describe('sign out flow', () => {
  it('posts logout, verifies the session is gone, then navigates to /login', async () => {
    const calls: string[] = []
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      calls.push(url)
      return url.includes('logout') ? new Response('{}', { status: 200 }) : new Response('{}', { status: 401 })
    }))
    const replace = vi.fn()
    vi.stubGlobal('location', { replace })
    vi.stubGlobal('sessionStorage', { removeItem: vi.fn() })
    await expect(performSignOut()).resolves.toBeNull()
    expect(calls[0]).toContain('/api/auth/logout')
    expect(calls[1]).toContain('/api/auth/me')
    expect(replace).toHaveBeenCalledWith('/login')
    vi.unstubAllGlobals()
  })

  it('reports failure instead of pretending when the session survives', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 200 })))
    vi.stubGlobal('location', { replace: vi.fn() })
    await expect(performSignOut()).resolves.toContain('still signed in')
    vi.unstubAllGlobals()
  })
})
