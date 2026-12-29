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
    const shell = page.locator('.switcher-shell')
    const pill = required((await trigger.boundingBox()) ?? undefined)
    const resting = await shell.boundingBox()
    expect(resting).toMatchObject({ ...pill, x: expect.closeTo(pill.x, 0) })
    await trigger.click()
    const picker = shell.getByRole('navigation')
    await expect(picker).toBeVisible()
    await expect
      .poll(() =>
        shell.evaluate((surface) => {
          const box = surface.getBoundingClientRect()
          const content = surface.querySelector('nav')?.getBoundingClientRect()
          return (
            !!content &&
            content.height > 0 &&
            box.y < content.y &&
            box.bottom >= content.bottom &&
            box.left <= content.left &&
            box.right >= content.right &&
            Math.abs(box.left + box.width / 2 - window.innerWidth / 2) < 1
          )
        }),
      )
      .toBe(true)
    expect(await trigger.boundingBox()).toEqual(pill)
    await page.keyboard.press('Escape')
    await expect(trigger).toBeFocused()
    await expect.poll(() => shell.boundingBox()).toEqual(resting)
  }
})

test('Home opens the active roster and its invitation controls', async ({ page }) => {
  await page.goto('/')
  const navigation = page.getByRole('navigation', { name: 'Organization', exact: true })
  await expect(navigation.getByRole('link', { name: 'Organization settings' })).toHaveAttribute(
    'href',
    '/organizations/one/settings',
  )
  await navigation.getByRole('link', { name: 'Members' }).click()
  await expect(page.getByRole('searchbox', { name: 'Find members' })).toBeVisible()
  await page.getByRole('link', { name: 'Invite people' }).click()
  await expect(page.getByRole('button', { name: 'Invitations', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  )
})
