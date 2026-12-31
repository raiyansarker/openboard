import { expect, test } from './fixtures'

const serverUrl = 'https://openboard.example.com/mcp'
test('agent setup copies the MCP address and handles disabled servers', async ({ page }) => {
  let enabled = true
  await page.route('**/api/agents', (route) =>
    route.fulfill({ json: { grants: [], serverUrl: enabled ? serverUrl : '' } }),
  )
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'clipboard', {
      value: {
        writeText: async (value: string) => {
          document.body.dataset.copied = value
        },
      },
    })
  })
  await page.goto('/settings/agents')
  await expect(page.getByRole('heading', { name: 'No agents connected' })).toBeVisible()
  await expect(page.getByLabel('MCP server URL')).toHaveValue(serverUrl)
  await page.getByRole('button', { name: 'Copy server URL' }).click()
  await expect(page.locator('body')).toHaveAttribute('data-copied', serverUrl)
  await expect(page.getByText('Server URL copied.')).toBeAttached()
  enabled = false
  await page.reload()
  await expect(page.getByText('Agent connections are disabled')).toBeVisible()
  await expect(page.getByLabel('MCP server URL')).toHaveCount(0)
})

test('mobile agent settings keep board permissions, setup and disconnection accessible', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 720 })
  const grants = [
    {
      id: 'studio',
      client: 'Studio assistant',
      title: 'Release planning',
      scope: 'board:read board:comment',
      expiresAt: Math.floor(Date.now() / 1000) + 3600,
      lastUsedAt: null,
    },
  ]
  const changes = [
    {
      boardId: 'launch',
      revision: 4,
      client: 'Studio assistant',
      title: 'Release planning',
      tool: 'post_comment',
      card: 'Announcement',
      createdAt: Math.floor(Date.now() / 1000),
    },
  ]
  await page.route('**/api/agents', (route) =>
    route.fulfill({ json: { serverUrl, grants, changes } }),
  )
  await page.route('**/api/agents/studio', (route) => route.fulfill({ status: 204 }))
  await page.goto('/settings/agents')
  const row = page.getByRole('listitem').filter({ hasText: 'Read, comment' })
  await expect(row).toContainText('Release planning')
  // The facts a reviewer needs are on the row itself, with nothing to open.
  await expect(row).toContainText('No board activity yet')
  await expect(row).toContainText(/Expires/)
  await expect(row.getByText('Unverified app')).toBeVisible()
  await expect(page.getByText(/signed this connection with a key/)).toBeVisible()
  await expect(page.getByRole('heading', { name: 'No agents connected' })).toHaveCount(0)
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320)
  const dialog = page.getByRole('dialog')
  await expect(page.getByLabel('MCP server URL')).toHaveValue(serverUrl)
  await page.getByRole('button', { name: 'Copy server URL' }).click()
  await expect(dialog).toHaveCount(0)
  const address = page.getByLabel('MCP server URL')
  expect(
    await address.evaluate(
      (field) => field.scrollWidth <= field.clientWidth && field.scrollHeight <= field.clientHeight,
    ),
  ).toBe(true)
  // The row action names the connection it revokes, so it is unambiguous in a
  // list of buttons.
  const revoke = row.getByRole('button', { name: 'Disconnect Studio assistant' })
  await revoke.click()
  await dialog.getByRole('button', { name: 'Keep connected' }).click()
  await revoke.click()
  await dialog.getByRole('button', { name: 'Disconnect' }).click()
  await expect(page.getByText('Agent access revoked.')).toBeVisible()
  await expect(page.getByRole('heading', { name: 'No agents connected' })).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320)
  await expect(page.getByText(/commented on “Announcement”/)).toBeVisible()
  await expect(page.getByLabel('MCP server URL')).toBeVisible()
})
