import { expect, test } from './fixtures'

test.use({ storageState: '.wrangler/test-state/directory.json' })

test('the directory filters memberships and switches without changing the role', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 660 })
  await page.goto('/organizations')
  const search = page.getByRole('searchbox', { name: 'Find an organization' })
  await search.fill('not in this team')
  await expect(page.getByRole('status')).toContainText('No organizations match')
  await page.getByRole('button', { name: 'Clear search' }).click()
  const studio = page.getByRole('listitem').filter({ hasText: '@arc-studio' })
  await expect(studio).toContainText('2 members · 0 boards')
  await expect(studio.getByRole('link', { name: 'Invitations' })).toBeVisible()
  const current = page.getByRole('listitem').filter({ hasText: '@stone' })
  await expect(current).toContainText('Active')
  await expect(current.getByRole('link', { name: 'Invitations' })).toHaveCount(0)
  await search.fill('@arc-studio')
  await expect(current).toHaveCount(0)
  await expect(page.getByRole('listitem')).toHaveCount(1)
  await studio.getByRole('button', { name: 'Switch to Arc Studio' }).click()
  await expect(page).toHaveURL('/')
  await expect(page.getByRole('button', { name: /Switch organization/ })).toContainText(
    'Arc Studio',
  )
  await page.goto('/organizations/one/settings?section=Invitations')
  await expect(page.getByRole('button', { name: 'Invitations' })).toHaveCount(0)
  await page.getByRole('button', { name: 'View members' }).click()
  await expect(page.getByRole('searchbox', { name: 'Find members' })).toBeVisible()
  await expect(page.getByRole('link', { name: 'Invite people' })).toHaveCount(0)
  await expect(page.getByRole('combobox', { name: /Role for/ })).toHaveCount(0)
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320)
})

test('filter the roster, cancel an ownership change and preserve the last owner', async ({
  page,
}) => {
  await page.goto('/organizations/three/settings?section=Members')
  const list = page.getByRole('list', { name: 'Organization members' })
  await expect(list.getByRole('listitem')).toHaveCount(2)
  await expect(page.getByRole('button', { name: 'Leave', exact: true })).toHaveCount(0)
  const filter = page.getByLabel('Filter by role')
  await filter.selectOption('member')
  await expect(list.getByRole('listitem')).toHaveCount(1)
  await expect(list).toContainText('peer@example.com')
  await page.getByLabel('Find members').fill('directory@')
  await page.getByRole('button', { name: 'Clear filters' }).click()
  await expect(list.getByRole('listitem')).toHaveCount(2)
  const role = page.getByLabel('Role for peer@example.com')
  await role.selectOption('owner')
  await expect(page.getByRole('dialog')).toContainText('Owners can grant ownership')
  await expect(page.getByRole('button', { name: 'Cancel' })).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(role).toHaveValue('member')
})

test('invite, recover from denied clipboard access and revoke', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 670 })
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'clipboard', { value: undefined })
  })
  await page.goto('/organizations/three/settings?section=Invitations')
  const email = page.getByLabel('Email address')
  const submit = page.getByRole('button', { name: 'Invite', exact: true })
  await email.fill('peer@example.com')
  await submit.click()
  await expect(page.getByRole('alert')).toContainText('already a member')
  const address = 'colleague.with.a.long.email.address@example.com'
  await email.fill(address)
  await submit.click()
  await expect(page.getByText(address, { exact: true })).toBeVisible()
  await email.fill(address)
  await submit.click()
  await expect(page.getByRole('alert')).toContainText('already pending')
  await page.getByRole('button', { name: 'Copy link' }).click()
  await expect(page.getByLabel('Invitation link')).toHaveValue(/\/invitations\//)
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320)
  await page.getByRole('button', { name: 'Revoke', exact: true }).click()
  await page.getByRole('button', { name: 'Revoke invitation' }).click()
  await expect(page.getByText('No pending invitations.')).toBeVisible()
})
