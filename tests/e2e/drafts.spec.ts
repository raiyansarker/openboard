import { expect, test } from './fixtures'

test('profile changes survive canceled navigation, sign-out and team switching', async ({
  browser,
}) => {
  const page = await browser.newPage({ storageState: '.wrangler/test-state/peer.json' })
  try {
    await page.goto('/profile')
    const name = page.getByLabel('Display name')
    await name.fill('My edited name')
    const team = page.getByRole('button', { name: /Switch organization/ })
    const prompt = page.getByRole('dialog', { name: 'Discard changes?' })
    const keep = prompt.getByRole('button', { name: 'Keep editing' })
    await team.click()
    await page.getByRole('button', { name: /Arc Studio/ }).click()
    await expect(keep).toBeFocused()
    await keep.click()
    await expect(team).toContainText('Stone')
    await page.getByRole('button', { name: 'Account', exact: true }).click()
    await page.getByRole('button', { name: 'Sign out', exact: true }).click()
    await expect(prompt).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(name).toHaveValue('My edited name')
    expect((await page.request.get('/api/boards')).status()).toBe(200)
    await page.getByRole('link', { name: 'Back to boards' }).click()
    await prompt.getByRole('button', { name: 'Discard and leave' }).click()
    await expect(page).toHaveURL('/')
    await expect(team).toContainText('Stone')
    await expect(page.getByRole('button', { name: 'Account', exact: true })).toContainText('Robin')
  } finally {
    await page.close()
  }
})

test('organization tabs retain drafts until the user chooses to leave', async ({ page }) => {
  await page.goto('/organizations/one/settings')
  const input = page.getByLabel('Organization name')
  await input.fill('Draft name')
  const members = page.getByRole('button', { name: 'Members', exact: true })
  await members.click()
  await page.getByRole('button', { name: 'Keep editing' }).click()
  await expect(input).toHaveValue('Draft name')
  await members.click()
  await page.getByRole('button', { name: 'Discard and leave' }).click()
  await expect(page.getByRole('searchbox', { name: 'Find members' })).toBeVisible()
  await page.getByRole('button', { name: 'General' }).click()
  await expect(input).not.toHaveValue('Draft name')
  await page.getByRole('link', { name: 'Organizations', exact: true }).click()
  await page.getByRole('link', { name: 'Create organization' }).click()
  await input.fill('New organization draft')
  await page.getByRole('link', { name: 'Back to boards' }).first().click()
  await page.getByRole('button', { name: 'Keep editing' }).click()
  await expect(input).toHaveValue('New organization draft')
})

test('the invitation inbox and review page can recover from service failures', async ({ page }) => {
  let offline = true
  for (const api of ['list-user-invitations', 'get-invitation']) {
    await page.route(`**/api/auth/organization/${api}*`, (route) =>
      offline ? route.fulfill({ status: 503, json: { message: 'Unavailable' } }) : route.continue(),
    )
  }
  await page.goto('/')
  await expect(page.getByRole('alert')).toContainText('Couldn’t check for invitations')
  offline = false
  const inbox = page.waitForResponse('**/api/auth/organization/list-user-invitations*')
  await page.getByRole('button', { name: 'Retry' }).click()
  expect((await inbox).status()).toBe(200)
  await expect(page.getByRole('alert')).toHaveCount(0)
  offline = true
  await page.goto('/invitations/expired')
  await expect(page.getByRole('alert')).toContainText('Couldn’t load your invitation')
  offline = false
  await page.getByRole('button', { name: 'Try again' }).click()
  await expect(page.getByRole('alert')).toContainText('expired or is no longer available')
})
