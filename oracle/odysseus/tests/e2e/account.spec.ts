import { readFileSync } from 'node:fs'
import type { Page } from '@playwright/test'
import { apiGet, apiPatch, apiPost, apiURL, create, expect, state, teamId, test } from './fixtures'

async function setSession(page: Page, key: 'invited' | 'first' | 'profile' | 'settings') {
  const { cookies } = JSON.parse(readFileSync(state(key), 'utf8'))
  await page.context().clearCookies()
  await page.context().addCookies(cookies)
}

test('sign-in offers Google and GitHub and allows retry', async ({ page }) => {
  await page.context().clearCookies()
  await page.route('**/api/auth/providers', (route) =>
    route.fulfill({ json: ['google', 'github'] }),
  )
  await page.goto('/onboarding')
  await expect(page).toHaveURL('/login')
  expect((await apiGet(page.request, '/api/boards')).status()).toBe(401)
  const failure = new URL('/?login=cancelled', page.url()).href
  for (const name of ['Google', 'GitHub']) {
    const redirect = `**/api/auth/${name.toLowerCase()}/redirect?*`
    await page.route(redirect, (route) =>
      route.fulfill({ status: 302, headers: { location: failure } }),
    )
    const request = page.waitForRequest(redirect)
    await page.getByRole('button', { name: `Continue with ${name}` }).click()
    expect(new URL((await request).url()).searchParams.get('next')).toBe('/')
    await expect(page.getByRole('alert')).toContainText('Sign-in wasn’t completed')
    await expect(page.getByRole('button', { name: `Continue with ${name}` })).toBeEnabled()
  }
})

test('home creates a board on mobile', async ({ page, request }) => {
  await page.setViewportSize({ width: 375, height: 667 })
  await page.goto('/')
  await page.getByRole('button', { name: 'Create board', exact: true }).click()
  const create = page.getByRole('dialog').getByRole('button', { name: 'Create board' })
  await expect(create).toBeDisabled()
  await page.getByLabel('Board name').fill('Spring launch')
  const response = page.waitForResponse('**/api/boards')
  await create.click()
  const { board } = await (await response).json()
  try {
    await expect(page).toHaveURL(`/b/${board.id}`)
    await expect(
      page.getByRole('button', { name: 'Switch boards, current board: Spring launch' }),
    ).toBeVisible()
  } finally {
    await apiPost(request, `/api/boards/${board.id}`, { data: { type: 'board.delete' } })
  }
})

test('onboarding is required until an organization exists', async ({ page, initial }) => {
  await setSession(page, 'first')
  for (const path of [
    '/',
    '/login',
    '/profile',
    '/settings/organizations/new',
    `/b/${initial.board.id}`,
  ]) {
    await page.goto(path)
    await expect(page).toHaveURL('/onboarding')
  }
  expect((await apiGet(page.request, '/api/boards')).status()).toBe(403)
  expect((await apiGet(page.request, `/api/boards/${initial.board.id}/live`)).status()).toBe(403)
  await page.getByLabel('Organization name').fill('North Star')
  const handle = page.getByLabel('Organization handle')
  await expect(handle).toHaveValue('north-star')
  await handle.fill('north-star-team')
  const request = page.waitForRequest(
    (r) => r.method() === 'POST' && r.url() === apiURL + '/api/organizations',
  )
  await page.getByRole('button', { name: 'Create organization' }).click()
  expect((await request).postDataJSON()).toMatchObject({
    name: 'North Star',
    slug: 'north-star-team',
  })
  await expect(page).toHaveURL('/')
  await expect(page.getByText('North Star', { exact: true })).toBeVisible()
  expect((await apiGet(page.request, '/api/boards')).status()).toBe(200)
  await page.goto('/onboarding')
  await expect(page).toHaveURL('/')
  await page.getByRole('button', { name: /Switch organization/ }).click()
  await page.getByRole('link', { name: 'Create organization' }).click()
  await expect(page).toHaveURL('/settings/organizations/new')
  await page.getByLabel('Organization name').fill('Second Team')
  await page.getByRole('button', { name: 'Create organization' }).click()
  await expect(page.getByRole('button', { name: /Switch organization/ })).toContainText(
    'Second Team',
  )
})

test('existing members skip onboarding even without an active organization', async ({ page }) => {
  await page.goto('/onboarding')
  await expect(page).toHaveURL('/')
  await expect(page.getByRole('heading', { name: /Boards/ })).toBeVisible()
  await page.goto('/login')
  await expect(page).toHaveURL('/')
})

test('home searches and opens a board', async ({ page, initial }) => {
  await page.goto('/')
  const search = page.getByRole('searchbox')
  await search.fill(`missing-${crypto.randomUUID()}`)
  await expect(page.getByText('No boards match your search.')).toBeVisible()
  const sort = page.getByRole('combobox', { name: 'Sort boards' })
  await sort.click()
  await page.getByRole('option', { name: 'Name (A–Z)' }).click()
  await expect(sort).toHaveText('Name (A–Z)')
  await search.fill(initial.board.title)
  await page.getByRole('link', { name: initial.board.title }).click()
  await expect(page).toHaveURL(`/b/${initial.board.id}`)
  await page.getByRole('link', { name: 'Home', exact: true }).click()
  await expect(page).toHaveURL('/')
})

test('the floating rail connects home and boards', async ({ page, initial }) => {
  await page.goto(`/b/${initial.board.id}`)
  await page.getByRole('link', { name: 'Workspace home' }).click()
  await page.getByRole('button', { name: 'Find a board' }).click()
  await expect(page.getByRole('searchbox')).toBeFocused()
  await page.setViewportSize({ width: 375, height: 740 })
  await page.getByRole('button', { name: 'Workspace tools' }).click()
  await page
    .getByRole('navigation', { name: 'Workspace actions' })
    .getByRole('button', { name: 'New board' })
    .click()
  await expect(page.getByRole('dialog', { name: 'Create board' })).toBeVisible()
})

test('account dropdown shows provider photo, edits a profile and signs out', async ({ page }) => {
  await setSession(page, 'profile')
  await page.goto('/')
  const account = page.getByRole('button', { name: 'Account', exact: true })
  await expect(account.locator('img')).toHaveAttribute('src', '/covers/tide.svg')
  await account.click()
  await page
    .getByRole('dialog', { name: 'Account options' })
    .getByRole('link', { name: 'My profile' })
    .click()
  await expect(page).toHaveURL('/settings/profile')
  await page.getByLabel('Display name').fill('Robin West')
  await page.getByRole('button', { name: 'Save changes' }).click()
  await expect(account).toContainText('Robin West')
  await expect(account.locator('img')).toHaveAttribute('src', '/covers/tide.svg')
  await page
    .getByLabel('Choose photo')
    .setInputFiles({ name: 'invalid.png', mimeType: 'image/png', buffer: Buffer.from('invalid') })
  await expect(page.getByRole('alert')).toContainText('Couldn’t open this image')
  await page.getByLabel('Display name').fill('Robin Hill')
  await page.getByLabel('Choose photo').setInputFiles({
    name: 'avatar.png',
    mimeType: 'image/png',
    buffer: Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
      'base64',
    ),
  })
  const preview = page.locator('main form img')
  await expect(preview).toHaveJSProperty('naturalWidth', 192)
  const photo = await preview.getAttribute('src')
  await page.getByRole('button', { name: 'Save changes' }).click()
  await expect(account).toContainText('Robin Hill')
  await expect(page.getByText('Profile saved')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Save changes' })).toHaveCount(0)
  const displayName = page.getByLabel('Display name')
  await displayName.fill('Temporary draft')
  await page.getByRole('button', { name: 'Discard changes' }).click()
  await expect(displayName).toHaveValue('Robin Hill')
  const avatar = account.locator('img')
  await expect(avatar).toHaveJSProperty('naturalWidth', 192)
  const bytes = await avatar.evaluate(async (image: HTMLImageElement) => {
    const response = await fetch(image.currentSrc)
    return Array.from(new Uint8Array(await response.arrayBuffer()))
  })
  expect('data:image/webp;base64,' + Buffer.from(bytes).toString('base64')).toBe(photo)
  await page.getByRole('button', { name: 'Remove' }).click()
  await page.getByRole('button', { name: 'Save changes' }).click()
  await expect(account.locator('img')).toHaveCount(0)
  await account.click()
  await page.getByRole('button', { name: 'Sign out' }).click()
  await expect(page).toHaveURL('/login')
})

test('organization switcher, creation link and independent settings on mobile', async ({
  page,
  initial,
  url,
}) => {
  await page.setViewportSize({ width: 375, height: 720 })
  await setSession(page, 'settings')
  await page.goto('/')
  const toggle = page.getByRole('button', { name: /Switch organization/ })
  await expect(toggle).toContainText('Stone')
  await page.goto(`/b/${initial.board.id}`)
  await page.getByRole('button', { name: /Switch boards/ }).click()
  await page.getByRole('button', { name: 'Back to organizations' }).click()
  await page.getByRole('button', { name: 'Ocean' }).click()
  await expect(page.getByText('No boards found.')).toBeVisible()
  await page.goto('/')
  await toggle.click()
  await expect(page.getByRole('link', { name: 'Create organization' })).toHaveAttribute(
    'href',
    '/settings/organizations/new',
  )
  await page.getByRole('button', { name: /Ocean/ }).click()
  await expect(toggle).toContainText('Ocean')
  await expect(page.getByRole('link', { name: initial.board.title })).toHaveCount(0)
  expect(await (await apiGet(page.request, '/api/boards')).json()).toEqual([])
  for (const suffix of ['', '/live', '/cover', '/cards/test/comments', '/cards/test/photos/test']) {
    expect((await apiGet(page.request, url + suffix)).status()).toBe(404)
  }
  expect((await apiPost(page.request, url, { data: { type: 'board.delete' } })).status()).toBe(404)
  await toggle.click()
  await page.getByRole('link', { name: 'Settings for Stone' }).click()
  const original = await page.getByLabel('Organization name').inputValue()
  try {
    await page.getByLabel('Organization name').fill('Stone Studio')
    await page.getByRole('button', { name: 'Save changes' }).click()
    await expect(page.getByText('Settings saved')).toBeVisible()
    await expect(toggle).toContainText('Ocean')
    await toggle.click()
    await expect(page.getByRole('link', { name: 'Settings for Stone Studio' })).toBeVisible()
    await page.getByRole('link', { name: 'Settings for Ocean' }).click()
    await expect(page.getByText(/Only owners and admins/)).toBeVisible()
    await expect(page.getByRole('button', { name: 'Save changes' })).toHaveCount(0)
    const other = await create(page.request, 'Ocean planning')
    await page.goto(`/b/${other.board.id}`)
    await page.getByRole('button', { name: /Switch boards/ }).click()
    const picker = page.getByRole('navigation', { name: 'Boards by organization' })
    await picker.getByRole('button', { name: 'Back to organizations' }).click()
    await picker.getByRole('button', { name: 'Stone Studio' }).click()
    const destination = picker.getByRole('button', { name: initial.board.title })
    await expect(destination).toBeVisible()
    expect((await apiGet(page.request, url)).status()).toBe(404)
    await expect(picker.getByRole('searchbox')).toHaveCount(0)
    await destination.click()
    await expect(page).toHaveURL(`/b/${initial.board.id}`)
    expect((await apiGet(page.request, url)).status()).toBe(200)
    expect((await apiGet(page.request, `/api/boards/${other.board.id}`)).status()).toBe(404)

    await page.setViewportSize({ width: 1024, height: 720 })
    await page.getByRole('button', { name: /Switch boards/ }).click()
    const ocean = picker.getByRole('button', { name: 'Ocean', exact: true })
    await ocean.click()
    const planning = picker.getByRole('button', { name: other.board.title })
    await expect(planning).toBeVisible()
    // Keep the picker open while another session action changes membership.
    const leave = await apiPost(page.request, `/api/organizations/${teamId('two')}/leave`)
    expect(leave.status()).toBe(204)
    await planning.click()
    await expect(picker.getByRole('alert')).toContainText('no longer have access')
    await expect(planning).toHaveCount(0)
    await expect(page).toHaveURL(`/b/${initial.board.id}`)
    await picker.getByRole('button', { name: 'Stone Studio' }).click()
    await ocean.click()
    await expect(picker.getByRole('alert')).toContainText('no longer have access')
    await expect(planning).toHaveCount(0)
  } finally {
    // The shared fixture name is also used by the board picker in other files.
    const reset = await apiPatch(page.request, `/api/organizations/${teamId('one')}`, {
      data: { name: original },
    })
    expect(reset.status()).toBe(204)
  }
})

test('invite a new user, promote them and remove board access', async ({
  page,
  browser,
  url,
  snapshot,
  change,
}) => {
  await page.goto('/settings/organization')
  await page.getByRole('link', { name: 'Invitations' }).click()
  const email = 'invited@example.com'
  await page.getByLabel('Email address').fill(email)
  await page.getByRole('button', { name: 'Invite', exact: true }).click()
  await expect(page.getByText(email, { exact: true })).toBeVisible()
  const guest = await browser.newPage()
  try {
    await setSession(guest, 'invited')
    await guest.goto('/')
    await guest.getByRole('link', { name: 'Review' }).click()
    await guest.getByRole('button', { name: 'Accept invitation' }).click()
    await expect(guest).toHaveURL('/')
    expect((await apiGet(guest.request, url)).status()).toBe(200)
    expect(
      (
        await apiPost(guest.request, `/api/organizations/${teamId('one')}/invitations`, {
          data: { email: 'other@example.com', role: 'member' },
        })
      ).status(),
    ).toBe(403)
    await page.getByRole('link', { name: 'Members', exact: true }).click()
    await page.getByLabel(`Role for ${email}`).click()
    await page.getByRole('option', { name: 'Admin', exact: true }).click()
    await page.getByRole('button', { name: 'Change role' }).click()
    await expect(page.getByText('Role updated.')).toBeVisible()
    await guest.evaluate(
      (url) =>
        new Promise<void>((resolve, reject) => {
          const ws = new WebSocket(`${url}/live?since=0`)
          ws.onopen = () => resolve()
          ws.onerror = () => reject()
          ws.onclose = (e) => (document.body.dataset.closed = String(e.code))
          ws.onmessage = (e) => {
            if (e.data.includes('After removal')) document.body.dataset.leaked = 'true'
          }
        }),
      apiURL + url,
    )
    await page.getByLabel(`Remove ${email}`).click()
    await page.getByRole('button', { name: 'Remove member' }).click()
    await expect(page.getByText('Member removed.')).toBeVisible()
    expect((await apiGet(guest.request, url)).status()).toBe(403)
    const before = await snapshot()
    const denied = await apiPost(guest.request, url, {
      data: { type: 'board.rename', title: 'Former member edit' },
    })
    expect(denied.status()).toBe(403)
    expect(
      (await apiGet(guest.request, `${url}/live?since=${before.board.revision}`)).status(),
    ).toBe(403)
    expect(await snapshot()).toEqual(before)
    await change({ type: 'board.rename', title: 'After removal' })
    await expect(guest.locator('body')).toHaveAttribute('data-closed', '1008')
    await expect(guest.locator('body')).not.toHaveAttribute('data-leaked', 'true')
    await guest.reload()
    await expect(guest).toHaveURL('/onboarding')
  } finally {
    await guest.close()
  }
})

test('tile actions, account settings and organization directory', async ({ page, initial }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Account', exact: true }).waitFor()
  const actions = page.getByRole('button', { name: `Actions for ${initial.board.title}` })
  await actions.click()
  await page.context().grantPermissions(['clipboard-write', 'clipboard-read'])
  await page.getByRole('button', { name: 'Copy link' }).click()
  await expect(page.getByText('Link copied')).toBeVisible()
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(
    new URL(`/b/${initial.board.id}`, page.url()).href,
  )
  await page.keyboard.press('Escape')
  await expect(actions).toBeFocused()
  await actions.click()
  await page.getByRole('link', { name: 'Board settings' }).click()
  await expect(page).toHaveURL(`/b/${initial.board.id}/settings`)
  await page.goto('/')
  await page.getByRole('button', { name: 'Account', exact: true }).click()
  await page.getByRole('link', { name: 'Settings', exact: true }).click()
  await expect(page).toHaveURL('/settings')
  await page
    .getByRole('navigation', { name: 'Settings pages' })
    .getByRole('link', { name: /Organizations/ })
    .click()
  await expect(page.getByRole('heading', { name: 'Organizations' })).toBeVisible()
  await page.getByRole('link', { name: 'Members', exact: true }).click()
  await expect(page.getByRole('link', { name: 'Members', exact: true })).toHaveAttribute(
    'aria-current',
    'page',
  )
  await page.getByRole('link', { name: 'Overview' }).click()
  await page.getByRole('link', { name: 'Invitations', exact: true }).click()
  await expect(page.getByRole('link', { name: 'Invitations', exact: true })).toHaveAttribute(
    'aria-current',
    'page',
  )
  await page
    .getByRole('navigation', { name: 'Settings pages' })
    .getByRole('link', { name: 'Organizations', exact: true })
    .click()
  await page.getByRole('link', { name: /Settings for/ }).click()
  await expect(page).toHaveURL('/settings/organization')
})
