import { expect, test } from './fixtures'

test('share previews guest roles and public viewing locally and copies only the board link', async ({
  page,
  initial,
}) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'clipboard', {
      value: {
        writeText: async (value: string) => {
          document.body.dataset.copied = value
        },
      },
    })
  })
  await page.goto(`/b/${initial.board.id}`)
  const trigger = page.getByRole('button', { name: 'Share board' })
  await trigger.click()
  const popup = page.getByRole('dialog', { name: 'Share board' })
  await expect(popup).toBeVisible()
  await expect(popup).not.toContainText(page.url())
  await expect(popup.locator('input')).toHaveCount(1)
  const email = popup.getByLabel('Guest email')
  await expect(email.locator('..')).toHaveCSS('height', '40px')
  await email.fill('alex@example.com')
  await popup.getByRole('button', { name: 'Add guest' }).click()
  const role = popup.getByLabel('Role for alex@example.com')
  await expect(role).toHaveText('Viewer')
  await role.click()
  await page.getByRole('option', { name: /Editor/ }).click()
  await expect(role).toHaveText('Editor')
  const viewing = popup.getByRole('switch', { name: 'Public viewing' })
  await viewing.click()
  await expect(popup).toContainText('View only')
  await popup.getByRole('button', { name: 'Copy link' }).click()
  await expect(page.locator('body')).toHaveAttribute('data-copied', page.url())
  await expect(popup.getByRole('button', { name: 'Copied' })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(trigger).toBeFocused()
  await trigger.click()
  await expect(viewing).not.toBeChecked()
  await expect(role).toHaveCount(0)
  await page.mouse.click(8, 8)
  await expect(popup).toHaveCount(0)
})

test('mobile share keeps the link hidden when copying fails', async ({ page, initial }) => {
  await page.setViewportSize({ width: 320, height: 640 })
  await page.addInitScript(() =>
    Object.defineProperty(navigator, 'clipboard', { value: undefined }),
  )
  await page.goto(`/b/${initial.board.id}`)
  await page.getByRole('button', { name: 'Share board' }).click()
  const popup = page.getByRole('dialog', { name: 'Share board' })
  await popup.getByRole('button', { name: 'Copy link' }).click()
  await expect(popup.getByRole('status')).toContainText('Couldn’t copy')
  await expect(popup).not.toContainText(page.url())
  await expect(popup.locator('input')).toHaveCount(1)
  expect(await popup.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true)
})
