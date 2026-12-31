import { expect, test } from './fixtures'

test.use({ storageState: { cookies: [], origins: [] } })

test('signed-out visitors go to sign-in without loading private board data', async ({ page }) => {
  const boardRequests: string[] = []
  page.on('request', (request) => {
    if (new URL(request.url()).pathname.startsWith('/api/boards'))
      boardRequests.push(request.method())
  })
  await page.setViewportSize({ width: 320, height: 640 })
  const response = await page.goto('/')
  expect(response?.status()).toBe(200)
  expect(response?.headers()['cache-control']).toContain('no-store')
  await expect(page).toHaveURL('/login')
  await expect(page.getByRole('heading', { name: 'Welcome to Open Board' })).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320)
  await page.reload()
  await expect(page).toHaveURL('/login')
  expect(boardRequests).toEqual([])
})
