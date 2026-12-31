import { newId } from '../../src/client/id'
import { apiGet, apiPost, expect, required, state, teamId, test } from './fixtures'

test('the centered pill grows around each picker and returns to its original bounds', async ({
  page,
  initial,
}) => {
  for (const path of ['/', '/settings', `/b/${initial.board.id}`]) {
    await page.goto(path)
    const trigger = page.getByRole('button', { name: /^Switch (organization|boards)/ })
    await expect(trigger).toBeVisible()
    await expect(trigger).not.toContainText('Select organization')
    await page.evaluate(() => document.fonts.ready)
    const shell = page.locator('.switcher').filter({ has: trigger }).locator('.switcher-shell')
    const pill = required((await trigger.boundingBox()) ?? undefined)
    const resting = await shell.boundingBox()
    expect(resting).toMatchObject({ ...pill, x: expect.closeTo(pill.x, 0) })
    await trigger.click()
    const picker = page.getByRole('navigation', { name: /Organizations|Boards by organization/ })
    await expect(picker).toBeVisible()
    await expect
      .poll(() =>
        page.evaluate(() => {
          const surface = document.querySelector('.switcher-shell')?.getBoundingClientRect()
          const content = document.querySelector('.switcher nav')?.getBoundingClientRect()
          return (
            !!surface &&
            !!content &&
            content.height > 0 &&
            surface.y < content.y &&
            surface.bottom >= content.bottom &&
            surface.left <= content.left &&
            surface.right >= content.right &&
            Math.abs(surface.left + surface.width / 2 - window.innerWidth / 2) < 1
          )
        }),
      )
      .toBe(true)
    if (path.startsWith('/b/')) {
      await expect(picker.locator('input')).toHaveCount(0)
      const headings = picker.getByRole('heading')
      await expect(headings).toHaveText(['Organizations', 'Boards'])
      const [orgs, boards] = await headings.evaluateAll((nodes) =>
        nodes.map((node) => node.getBoundingClientRect().toJSON()),
      )
      expect(orgs.y).toBeCloseTo(boards.y, 0)
      expect(orgs.right).toBeLessThan(boards.left)
    }
    expect(await trigger.boundingBox()).toEqual(pill)
    await page.keyboard.press('Escape')
    await expect(trigger).toBeFocused()
    await expect.poll(() => shell.boundingBox()).toEqual(resting)
  }
})

test('Home opens the active organization and its roster controls', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: /^Switch organization/ }).click()
  const navigation = page.getByRole('navigation', { name: 'Organizations', exact: true })
  await expect(navigation.getByRole('link', { name: /^Settings for / })).toHaveAttribute(
    'href',
    '/settings/organization',
  )
  await navigation.getByRole('link', { name: /^Members of / }).click()
  await expect(page.getByRole('searchbox', { name: 'Find members' })).toBeVisible()
  await page.getByRole('link', { name: 'Invitations' }).click()
  await expect(page.getByRole('link', { name: 'Invitations', exact: true })).toHaveAttribute(
    'aria-current',
    'page',
  )
})

test('the account island grows inward and returns focus on Escape', async ({ page }) => {
  await page.goto('/')
  const account = page.getByRole('button', { name: 'Account', exact: true })
  const shell = page.locator('.switcher').filter({ has: account }).locator('.switcher-shell')
  for (const width of [1280, 375]) {
    await page.setViewportSize({ width, height: 800 })
    await expect(account).toBeVisible()
    await page.evaluate(() => document.fonts.ready)
    const closed = required((await account.boundingBox()) ?? undefined)
    await expect.poll(() => shell.boundingBox()).toEqual(closed)
    await account.click()
    const panel = page.getByRole('dialog', { name: 'Account options' })
    await expect(panel.getByRole('link', { name: 'My profile' })).toBeVisible()
    await expect(panel.getByRole('link', { name: 'Settings' })).toBeVisible()
    await expect(panel.getByRole('button', { name: 'Sign out' })).toBeVisible()
    await expect(panel).not.toContainText('@')
    await expect
      .poll(async () => {
        const box = await shell.boundingBox()
        return (
          !!box &&
          box.x >= 0 &&
          box.width > closed.width &&
          Math.abs(box.x + box.width - closed.x - closed.width) < 1
        )
      })
      .toBe(true)
    expect(await account.boundingBox()).toEqual(closed)
    await page.keyboard.press('Escape')
    await expect(account).toBeFocused()
    await expect.poll(() => shell.boundingBox()).toEqual(closed)
  }
})

test('create a board in another organization directly from the picker', async ({
  browser,
  initial,
  change,
  api,
  url,
}) => {
  const context = await browser.newContext({ storageState: state('links') })
  const activate = () => apiPost(context.request, `/api/organizations/${teamId('one')}/activate`)
  let created: string | undefined
  try {
    expect((await activate()).ok()).toBe(true)
    const page = await context.newPage()
    await page.goto(`/b/${initial.board.id}`)
    await page.getByRole('button', { name: /Switch boards/ }).click()
    const picker = page.getByRole('navigation', { name: 'Boards by organization' })
    const navigations: string[] = []
    page.on('request', (request) => {
      if (request.isNavigationRequest()) navigations.push(request.url())
    })
    const cedar = picker.getByRole('button', { name: 'Cedar', exact: true })
    await cedar.click()
    await expect(cedar).toHaveAttribute('aria-pressed', 'true')
    await expect(picker.getByText('Switch to Cedar')).toHaveCount(0)
    const create = picker.getByRole('button', { name: 'Create board', exact: true })
    await expect(create).toBeVisible()
    await expect.poll(async () => (await picker.boundingBox())?.height).toBeGreaterThanOrEqual(224)
    await create.click()
    await expect(picker.getByLabel('Board name')).toBeFocused()
    await expect(picker.getByRole('heading', { name: 'New board in Cedar' })).toBeVisible()
    await picker.getByRole('button', { name: 'Cancel' }).click()
    expect((await apiGet(context.request, `/api/boards/${initial.board.id}`)).ok()).toBe(true)
    await create.click()
    await picker.getByLabel('Board name').fill('Forest plan')
    const response = page.waitForResponse(
      (r) =>
        r.request().method() === 'POST' &&
        r.url().endsWith(`/organizations/${teamId('four')}/boards`),
    )
    await create.click()
    expect((await response).status()).toBe(201)
    await page.waitForURL(
      (url) => url.pathname.startsWith('/b/') && url.pathname !== `/b/${initial.board.id}`,
    )
    created = new URL(page.url()).pathname.split('/').pop()
    const result = await apiGet(context.request, `/api/boards/${created}`)
    expect(await result.json()).toMatchObject({
      organizationId: teamId('four'),
      board: { title: 'Forest plan' },
    })
    const trigger = page.getByRole('button', { name: /Switch boards/ })
    await expect(trigger).toContainText('Cedar')
    await change({ type: 'board.design', cover: 'tide' })
    await trigger.click()
    const stone = picker.getByRole('button', { name: 'Stone', exact: true })
    await stone.click()
    const destination = picker.getByRole('button', { name: initial.board.title, exact: true })
    const thumbnail = destination.locator('img')
    await expect(thumbnail).toHaveAttribute('src', '/covers/tide.svg')
    await expect
      .poll(() => thumbnail.evaluate((image) => (image as HTMLImageElement).naturalWidth))
      .toBeGreaterThan(0)
    await cedar.click()
    const uploaded = await api.post(url, {
      multipart: {
        command: JSON.stringify({ type: 'board.cover' }),
        photos: {
          name: newId(),
          mimeType: 'image/png',
          buffer: Buffer.from(
            'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
            'base64',
          ),
        },
      },
    })
    expect(uploaded.status()).toBe(200)
    await stone.click()
    await expect(thumbnail).toHaveJSProperty('naturalWidth', 1)
    // Give the previous live connection time to close before the new snapshot arrives.
    await page.route(`**/api/boards/${initial.board.id}`, async (route) => {
      await new Promise((resolve) => setTimeout(resolve, 350))
      await route.continue()
    })
    const shell = await page.locator('.switcher[data-board=true] .switcher-shell').elementHandle()
    await destination.click()
    await expect(page).toHaveURL(`/b/${initial.board.id}`)
    await expect(trigger).toContainText('Stone')
    expect(await shell.evaluate((element) => element.isConnected)).toBe(true)
    expect(navigations).toEqual([])
  } finally {
    if (created) {
      await apiPost(context.request, `/api/organizations/${teamId('four')}/activate`)
      await apiPost(context.request, `/api/boards/${created}`, { data: { type: 'board.delete' } })
    }
    await activate()
    await context.close()
  }
})
