import { apiGet, expect, state, teamId, test } from './fixtures'

test('profile changes survive canceled navigation, sign-out and team switching', async ({
  browser,
}) => {
  const page = await browser.newPage({ storageState: state('peer') })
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
    expect((await apiGet(page.request, '/api/boards')).status()).toBe(200)
    await page.getByRole('link', { name: 'Back to boards' }).click()
    await prompt.getByRole('button', { name: 'Discard and leave' }).click()
    await expect(page).toHaveURL('/')
    await expect(team).toContainText('Stone')
    await expect(page.getByRole('button', { name: 'Account', exact: true })).toContainText('Robin')
  } finally {
    await page.close()
  }
})

test('organization links retain drafts until the user chooses to leave', async ({ page }) => {
  await page.goto(`/organizations/${teamId('one')}/settings`)
  const input = page.getByLabel('Organization name')
  await input.fill('Draft name')
  const members = page.getByRole('link', { name: 'Members', exact: true })
  await members.click()
  await page.getByRole('button', { name: 'Keep editing' }).click()
  await expect(input).toHaveValue('Draft name')
  await members.click()
  await page.getByRole('button', { name: 'Discard and leave' }).click()
  await expect(page.getByRole('searchbox', { name: 'Find members' })).toBeVisible()
  await page.getByRole('link', { name: 'General' }).click()
  await expect(input).not.toHaveValue('Draft name')
  await page
    .getByRole('navigation', { name: 'Settings pages' })
    .getByRole('link', { name: 'Organizations', exact: true })
    .click()
  await page.getByRole('link', { name: 'Create organization' }).click()
  await input.fill('New organization draft')
  await expect(page.getByText('@new-organization-draft', { exact: true })).toBeVisible()
  await page.getByLabel('Organization handle').fill('custom-team')
  await expect(page.getByText('@custom-team', { exact: true })).toBeVisible()
  await page.getByRole('link', { name: 'Cancel' }).click()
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

test('mobile organization edits show validation and discard failed changes cleanly', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 520 })
  await page.goto('/settings/organization')
  const handle = page.getByLabel('Organization handle')
  const save = page.getByRole('button', { name: 'Save changes' })
  const discard = page.getByRole('button', { name: 'Discard changes' })
  const original = await handle.inputValue()
  await expect(save).toHaveCount(0)
  await handle.fill('two--hyphens')
  await expect(handle).toHaveAccessibleDescription(/single hyphens/)
  await expect(save).toBeDisabled()
  await expect(discard).toBeInViewport()
  const hint = page.getByText(/single hyphens/)
  await expect
    .poll(async () => {
      const bottom = await hint.evaluate((el) => el.getBoundingClientRect().bottom)
      const top = await discard.evaluate((el) => el.getBoundingClientRect().top)
      return bottom < top
    })
    .toBe(true)
  await expect(handle).toBeInViewport({ ratio: 1 })
  await handle.fill('new-handle')
  await expect(save).toBeEnabled()
  await page.route('**/api/auth/organization/update', (route) =>
    route.fulfill({
      status: 400,
      json: { code: 'ORGANIZATION_SLUG_ALREADY_TAKEN', message: 'Taken' },
    }),
  )
  await save.click()
  await expect(page.getByRole('alert')).toContainText('That handle is taken')
  await discard.click()
  await expect(handle).toHaveValue(original)
  await expect(page.getByRole('alert')).toHaveCount(0)
  await expect(save).toHaveCount(0)
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320)
})
