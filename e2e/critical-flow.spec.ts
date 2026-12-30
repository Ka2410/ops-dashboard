import { expect, test } from '@playwright/test'

async function login(page: import('@playwright/test').Page, email: string, password: string) {
  // First visit redirects /login to the onboarding intro; mark it (and the
  // guided tour) done so flows start at the sign-in form deterministically.
  await page.addInitScript(() => {
    localStorage.setItem('opsboard-welcome-done', '1')
    localStorage.setItem('opsboard-tour-done', '1')
  })
  await page.goto('/login')
  await page.getByLabel(/email/i).fill(email)
  await page.getByLabel(/password/i).fill(password)
  await page.getByRole('button', { name: /sign in|log in/i }).click()
  await expect(page.getByRole('heading', { name: 'Request Board' })).toBeVisible()
}

test('admin can filter, open details and cancel a pending request', async ({ page }) => {
  await login(page, 'admin@example.com', 'Admin123!')
  await page.getByRole('button', { name: /^Pending/ }).first().click()
  const card = page.getByRole('button', { name: /REQ-.*, pending/ }).last()
  await expect(card).toBeVisible({ timeout: 30000 })
  const cardName = await card.innerText()
  const requestId = cardName.match(/REQ-\d+/)?.[0]
  expect(requestId).toBeTruthy()
  await card.click()
  await expect(page.getByRole('button', { name: 'Assign best provider' })).toBeVisible()
  await expect(page.getByText('Assignment candidates')).toBeVisible()
  await page.getByRole('button', { name: 'Cancel request' }).click()
  await page.getByRole('button', { name: 'Yes, cancel' }).click()
  // Real success required — no honest-conflict fallback. The frozen-mode
  // journal replay defect that hid behind that fallback is fixed; a 409
  // here is a regression and must fail this test.
  await expect(page.getByText(`${requestId} cancelled`)).toBeVisible()
  await expect(page.getByText(/could not be applied to the live world/)).toHaveCount(0)
  // The cancellation persists across reload (journal replay, same browser).
  await page.reload()
  await expect(page.getByRole('heading', { name: 'Request Board' })).toBeVisible()
  const status = await page.evaluate(async (id) => {
    const res = await fetch(`/api/requests/${id}`)
    const body = await res.json()
    return body.data?.status ?? body.status
  }, requestId)
  expect(status).toBe('cancelled')
})

test('viewer is read-only and cannot cancel or assign', async ({ page }) => {
  await login(page, 'viewer@example.com', 'Viewer123!')
  await expect(page.getByText('Read-only').first()).toBeVisible()
  await page.getByRole('button', { name: /^Pending/ }).first().click()
  const card = page.getByRole('button', { name: /REQ-.*, pending/ }).first()
  await expect(card).toBeVisible({ timeout: 30000 })
  await card.click()
  await expect(page.getByRole('button', { name: 'Cancel request' })).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Assign best provider' })).toHaveCount(0)
})

test('request list error state recovers via Retry', async ({ page }) => {
  let fail = true
  await page.route('**/api/requests?*', async (route) => {
    if (fail) return route.fulfill({ status: 500, contentType: 'application/json', body: '{"error":"boom"}' })
    return route.continue()
  })
  await login(page, 'admin@example.com', 'Admin123!')
  await expect(page.getByRole('alert').filter({ hasText: 'could not be loaded' }).first()).toBeVisible()
  fail = false
  await page.getByRole('button', { name: 'Retry' }).first().click()
  await expect(page.getByRole('button', { name: /REQ-/ }).first()).toBeVisible()
})

test('all requests table lives on its own page and ID link selects on board', async ({ page }) => {
  await login(page, 'admin@example.com', 'Admin123!')
  await page.getByRole('link', { name: 'All Requests' }).click()
  await expect(page.getByRole('heading', { name: 'All Requests' })).toBeVisible()
  await expect(page.getByLabel('Search all requests')).toBeVisible()
  await page.locator('tbody tr').first().getByRole('link', { name: /REQ-/ }).click()
  await expect(page).toHaveURL(/selected=REQ-/)
  await expect(page.getByRole('heading', { name: 'Request Board' })).toBeVisible()
})

test('viewer cannot open the audit log; admin can', async ({ page }) => {
  await login(page, 'viewer@example.com', 'Viewer123!')
  await expect(page.getByRole('link', { name: 'Audit Log' })).toHaveCount(0)
  await page.goto('/audit')
  await expect(page.getByText(/admin-only/)).toBeVisible()
})

test('admin audit investigation center: summary, filters, expand, pause', async ({ page }) => {
  const now = new Date().toISOString()
  await page.route('**/api/audit', (route) => route.fulfill({
    contentType: 'application/json',
    body: JSON.stringify({ data: [
      { id: 'audit-2', at: now, actor: 'admin@example.com', action: 'cancel', entityId: 'REQ-1040',
        detail: 'Cancelled pending request for Mona Adel',
        meta: { customerName: 'Mona Adel', before: 'pending', after: 'cancelled' } },
      { id: 'audit-1', at: now, actor: 'system', action: 'assign', entityId: 'REQ-1039',
        detail: 'Auto-assigned to Nour Transport — 2.0 km away',
        meta: { providerId: 'PRV-6', providerName: 'Nour Transport', customerName: 'Karim Laila',
          before: 'pending · unassigned', after: 'accepted · Nour Transport', score: 31, reason: '2.0 km away' } },
    ] }),
  }))
  await login(page, 'admin@example.com', 'Admin123!')
  await page.goto('/audit')
  await expect(page.getByRole('heading', { name: 'Audit Log' })).toBeVisible()
  await expect(page.getByText('Stale alerts')).toBeVisible()
  await expect(page.getByRole('button', { name: /Export CSV/ })).toBeVisible()
  await page.getByRole('button', { name: /^Assign/ }).first().click()
  await expect(page.getByText(/matching events/)).toBeVisible()
  await page.getByRole('button', { name: /Show details/ }).first().click()
  await expect(page.getByText(/Why:/).first()).toBeVisible()
  await expect(page.getByRole('link', { name: 'Request details' }).first()).toBeVisible()
  await expect(page.getByRole('link', { name: /Driver on map/ }).first()).toBeVisible()
  await page.getByRole('button', { name: /Pause live/ }).click()
  await expect(page.getByRole('button', { name: /Resume live/ })).toBeVisible()
})

test('public tracking page works without login and handles unknown ids', async ({ page }) => {
  await page.goto('/track/REQ-1001')
  await expect(page.getByRole('heading', { name: 'Track REQ-1001' })).toBeVisible()
  await page.goto('/track/REQ-9999')
  await expect(page.getByText(/could not find this shipment/i)).toBeVisible()
})

for (const width of [360, 430, 768, 1024, 1280]) {
  test(`no horizontal page scroll or nav overlap at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 })
    await login(page, 'admin@example.com', 'Admin123!')
    const overflow = await page.evaluate(() =>
      document.documentElement.scrollWidth - document.documentElement.clientWidth)
    expect(overflow).toBeLessThanOrEqual(0)
    await expect(page.getByRole('button', { name: /full screen map/i })).toHaveCount(0)
    await expect(page.getByRole('button', { name: 'Zoom in' })).toBeVisible()
    await expect(page.getByRole('button', { name: 'Zoom out' })).toBeVisible()
    const plus = await page.getByRole('button', { name: 'Zoom in' }).boundingBox()
    const minus = await page.getByRole('button', { name: 'Zoom out' }).boundingBox()
    if (width >= 768) { // presentation toggle is desktop/tablet only
      const panel = await page.getByRole('button', { name: /presentation mode|exit presentation/i }).boundingBox()
      expect(panel && plus && panel.y + panel.height <= plus.y - 8).toBeTruthy() // clean gap, no overlap
    }
    expect(plus && minus && plus.y + plus.height <= minus.y - 8).toBeTruthy() // clean gap, no overlap
    const copilot = await page.getByRole('button', { name: 'Ops Copilot' }).boundingBox()
    const attribution = await page.locator('.leaflet-control-attribution').boundingBox()
    const overlaps = (a: typeof copilot, b: typeof copilot) => !!a && !!b &&
      a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y
    expect(copilot).toBeTruthy()
    expect(overlaps(copilot, plus)).toBe(false)
    expect(overlaps(copilot, minus)).toBe(false)
    expect(overlaps(copilot, attribution)).toBe(false)
  })
}

test('duplicate and outdated live events never overwrite newer state', async ({ page }) => {
  await login(page, 'admin@example.com', 'Admin123!')
  const provider = await page.evaluate(async () => {
    const res = await fetch('/api/providers')
    const body = await res.json()
    return body.data[0]
  })
  const alert = { eventId: 'e2e-duplicate-1', epoch: 'e2e', occurredAt: new Date().toISOString(),
    entityId: 'system', version: 1, type: 'alert', data: { kind: 'anomaly', text: 'Duplicate probe alert' } }
  const outdated = { eventId: 'e2e-outdated-1', epoch: 'e2e', occurredAt: new Date().toISOString(),
    entityId: provider.id, version: 0, type: 'provider.updated',
    data: { ...provider, name: 'OUTDATED NAME', version: 0 } }
  const stream = [
    `event: hello\ndata: ${JSON.stringify({ epoch: 'e2e' })}\n`,
    `event: update\ndata: ${JSON.stringify(alert)}\n`,
    `event: update\ndata: ${JSON.stringify(alert)}\n`, // exact duplicate eventId
    `event: update\ndata: ${JSON.stringify(outdated)}\n`, // older version than stored
    '',
  ].join('\n')
  await page.route('**/api/events', (route) => route.fulfill({
    status: 200, contentType: 'text/event-stream', body: stream,
  }))
  await page.reload()
  await expect(page.getByRole('heading', { name: 'Request Board' })).toBeVisible()
  await page.getByRole('button', { name: /Notifications/ }).first().click()
  await expect(page.getByRole('dialog', { name: 'Notifications' }).getByText('Duplicate probe alert')).toHaveCount(1)
  await page.goto('/map')
  await expect(page.getByText(provider.name).first()).toBeVisible()
  await expect(page.getByText('OUTDATED NAME')).toHaveCount(0)
})

test('sign out ends the session and viewer can sign in after', async ({ page }) => {
  await login(page, 'admin@example.com', 'Admin123!')
  await page.getByRole('button', { name: 'Sign out' }).first().click()
  await expect(page).toHaveURL(/\/login/)
  await page.getByLabel(/email/i).fill('viewer@example.com')
  await page.getByLabel(/password/i).fill('Viewer123!')
  await page.getByRole('button', { name: /sign in|log in/i }).click()
  await expect(page.getByRole('heading', { name: 'Request Board' })).toBeVisible()
  await expect(page.getByText('Read-only').first()).toBeVisible()
})
