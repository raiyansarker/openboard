import { expect, required, test } from './fixtures'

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
