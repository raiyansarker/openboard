import { newId } from '../../src/client/id'
import { apiGet, apiPost, expect, state, teamId, test } from './fixtures'

test('sign-in keeps a shared board or settings path through a retry', async ({ page, initial }) => {
  await page.context().clearCookies()
  await page.route('**/api/auth/providers', (route) => route.fulfill({ json: ['google'] }))
  const redirect = '**/api/auth/google/redirect?*'
  await page.route(redirect, (route) => {
    const login = new URL('/login', page.url())
    login.searchParams.set('error', 'cancelled')
    login.searchParams.set('next', new URL(route.request().url()).searchParams.get('next') ?? '')
    return route.fulfill({ status: 302, headers: { location: login.href } })
  })
  for (const suffix of ['', '/settings', `?card=${newId()}`]) {
    const path = `/b/${initial.board.id}${suffix}`
    await page.goto(path)
    await expect(page.getByText('Sign in to open this board.')).toBeVisible()
    expect(new URL(page.url()).searchParams.get('next')).toBe(path)
    const request = page.waitForRequest(redirect)
    await page.getByRole('button', { name: 'Continue with Google' }).click()
    expect(new URL((await request).url()).searchParams.get('next')).toBe(path)
    await expect(page.getByRole('alert')).toContainText('Sign-in wasn’t completed')
    expect(new URL(page.url()).searchParams.get('next')).toBe(path)
  }
})

test('a shared link offers a switch only to a current member of that team', async ({
  browser,
  initial,
  url,
  change,
  page,
}) => {
  const path = `/b/${initial.board.id}`
  const context = await browser.newContext({ storageState: state('links') })
  const member = await context.newPage()
  try {
    const setActive = async (slug: string) => {
      const response = await apiPost(
        member.request,
        `/api/organizations/${teamId(slug)}/activate`,
        {},
      )
      expect(response.ok()).toBe(true)
    }
    await member.goto('/')
    await setActive('one')
    await member.goto(path)
    await expect(member.locator('[data-status]')).toHaveAttribute('data-status', 'live')
    await member.getByRole('button', { name: 'Share board' }).click()
    await expect(member.getByRole('link', { name: 'Members' })).toBeVisible()
    await expect(member.getByRole('link', { name: 'Invite people' })).toHaveCount(0)
    await member.keyboard.press('Escape')
    const secondTab = await context.newPage()
    await secondTab.goto('/')
    await secondTab.getByRole('button', { name: 'Create board', exact: true }).click()
    const dialog = secondTab.getByRole('dialog')
    await dialog.getByLabel('Board name').fill('Private draft')
    await setActive('four')
    await dialog.getByRole('button', { name: 'Create board' }).click()
    await expect(dialog.getByRole('alert')).toContainText('organization changed')
    await expect(dialog.getByLabel('Board name')).toHaveValue('Private draft')
    expect(await (await apiGet(member.request, '/api/boards')).json()).not.toContainEqual(
      expect.objectContaining({ title: 'Private draft' }),
    )
    await change({ type: 'board.rename', title: 'Changed while away' })
    await expect(member.getByRole('heading', { name: 'Board unavailable' })).toBeVisible()
    await member.getByRole('button', { name: 'Check access' }).click()
    await expect(member.getByRole('button', { name: 'Switch and open board' })).toBeVisible()
    await expect(member.getByText('Changed while away')).toHaveCount(0)
    expect((await apiGet(member.request, url)).status()).toBe(404)
    await member.goto(`${path}/settings`)
    await member.getByRole('button', { name: 'Switch and open board' }).click()
    await expect(member.getByLabel('Board name')).toHaveValue('Changed while away')
    await expect(member).toHaveURL(`${path}/settings`)
    await page.goto(path)
    await page.getByRole('button', { name: 'Share board' }).click()
    await page.getByRole('link', { name: 'Invite people' }).click()
    await expect(page.getByLabel('Email address')).toBeVisible()
    // Target the other workspace explicitly while both tabs have requests in flight.
    const cedar = teamId('four')
    const other = await apiPost(member.request, `/api/organizations/${cedar}/boards`, {
      data: { title: 'Cedar only' },
    })
    expect(other.status()).toBe(201)
    const { board, organizationId } = await other.json()
    try {
      expect(organizationId).toBe(cedar)
      expect((await apiGet(page.request, `/api/boards/${board.id}`)).status()).toBe(404)
      await page.goto(`/b/${board.id}`)
      await expect(page.getByRole('heading', { name: 'Board not found' })).toBeVisible()
      await expect(page.getByText('Cedar', { exact: true })).toHaveCount(0)
      await expect(page.getByRole('button', { name: 'Switch and open board' })).toHaveCount(0)
    } finally {
      await apiPost(member.request, `/api/boards/${board.id}`, { data: { type: 'board.delete' } })
    }
  } finally {
    await context.close()
  }
})
