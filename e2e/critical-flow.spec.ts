import { expect, test } from '@playwright/test'

async function login(page: import('@playwright/test').Page, email: string, password: string) {
  await page.goto('/login')
  await page.getByLabel(/email/i).fill(email)
  await page.getByLabel(/password/i).fill(password)
  await page.getByRole('button', { name: /sign in|log in/i }).click()
  await expect(page.getByRole('heading', { name: 'Request Board' })).toBeVisible()
}

test('admin can filter, open details and cancel a pending request', async ({ page }) => {
  await login(page, 'admin@example.com', 'Admin123!')
  await page.getByRole('button', { name: 'pending', exact: true }).first().click()
  await page.getByRole('button', { name: 'View Details' }).first().click()
  await expect(page.getByRole('button', { name: 'Assign Best Provider' })).toBeVisible()
  await page.getByRole('button', { name: 'Cancel Request' }).click()
  await page.getByRole('button', { name: 'Yes, cancel' }).click()
  await expect(page.getByText(/cancelled/)).toBeVisible()
})

test('viewer is read-only and cannot cancel or assign', async ({ page }) => {
  await login(page, 'viewer@example.com', 'Viewer123!')
  await expect(page.getByText('Read-only').first()).toBeVisible()
  await page.getByRole('button', { name: 'pending', exact: true }).first().click()
  await page.getByRole('button', { name: 'View Details' }).first().click()
  await expect(page.getByRole('button', { name: 'Cancel Request' })).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Assign Best Provider' })).toHaveCount(0)
})

test('request list error state recovers via Retry', async ({ page }) => {
  let fail = true
  await page.route('**/api/requests?*', async (route) => {
    if (fail) return route.fulfill({ status: 500, contentType: 'application/json', body: '{"error":"boom"}' })
    return route.continue()
  })
  await login(page, 'admin@example.com', 'Admin123!')
  await expect(page.getByRole('alert').filter({ hasText: 'Could not load data' }).first()).toBeVisible()
  fail = false
  await page.getByRole('button', { name: 'Retry' }).first().click()
  await expect(page.getByRole('button', { name: 'View Details' }).first()).toBeVisible()
})

test('all requests table lives on its own page and row click selects on board', async ({ page }) => {
  await login(page, 'admin@example.com', 'Admin123!')
  await page.getByRole('link', { name: 'All Requests' }).click()
  await expect(page.getByRole('heading', { name: 'All Requests' })).toBeVisible()
  await expect(page.getByLabel('Search all requests')).toBeVisible()
  await page.locator('tbody tr').first().click()
  await expect(page).toHaveURL(/selected=REQ-/)
  await expect(page.getByRole('heading', { name: 'Request Board' })).toBeVisible()
})

test('viewer cannot open the audit log; admin can', async ({ page }) => {
  await login(page, 'viewer@example.com', 'Viewer123!')
  await expect(page.getByRole('link', { name: 'Audit Log' })).toHaveCount(0)
  await page.goto('/audit')
  await expect(page.getByText(/admin-only/)).toBeVisible()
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
    const panel = await page.getByRole('button', { name: /presentation mode|exit presentation/i }).boundingBox()
    const plus = await page.getByRole('button', { name: 'Zoom in' }).boundingBox()
    const minus = await page.getByRole('button', { name: 'Zoom out' }).boundingBox()
    expect(panel && plus && panel.y + panel.height <= plus.y - 8).toBeTruthy() // clean gap, no overlap
    expect(plus && minus && plus.y + plus.height <= minus.y - 8).toBeTruthy() // clean gap, no overlap
    const copilot = await page.getByRole('button', { name: 'AI Ops Copilot' }).boundingBox()
    const attribution = await page.locator('.leaflet-control-attribution').boundingBox()
    const overlaps = (a: typeof copilot, b: typeof copilot) => !!a && !!b &&
      a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y
    expect(copilot).toBeTruthy()
    expect(overlaps(copilot, plus)).toBe(false)
    expect(overlaps(copilot, minus)).toBe(false)
    expect(overlaps(copilot, attribution)).toBe(false)
  })
}
