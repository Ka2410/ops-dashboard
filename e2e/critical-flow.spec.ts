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
  await expect(page.getByRole('button', { name: 'Assign Nearest Provider' })).toBeVisible()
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
  await expect(page.getByRole('button', { name: 'Assign Nearest Provider' })).toHaveCount(0)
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
