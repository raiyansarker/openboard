import { expect, required, test } from './fixtures'

test('chat reaches everyone here, takes board width and keeps its history', async ({
  page,
  initial,
  browser,
}) => {
  const other = await browser.newPage({ storageState: '.wrangler/test-state/peer.json' })
  await other.goto(`/b/${initial.board.id}`)
  await page.goto(`/b/${initial.board.id}`)
  await expect(page.locator('[data-status] [data-avatar]')).toHaveCount(2)
  const columns = page.locator('[data-board-surface] main')
  const wide = required((await columns.boundingBox()) ?? undefined)

  const trigger = page.getByRole('button', { name: 'Board chat' })
  await trigger.click()
  const sheet = page.getByRole('complementary', { name: 'Board chat' })
  await expect(sheet).toBeVisible()
  // A sheet, not a popover: the board gives up the width it occupies.
  const panel = required((await sheet.boundingBox()) ?? undefined)
  const narrow = required((await columns.boundingBox()) ?? undefined)
  expect(narrow.width).toBeLessThan(wide.width - panel.width / 2)
  expect(narrow.x + narrow.width).toBeLessThanOrEqual(panel.x + 1)

  await sheet.getByLabel('Message', { exact: true }).fill('Morning! Moving the launch card.')
  await sheet.getByRole('button', { name: 'Send message' }).click()
  await expect(sheet.locator('article')).toHaveCount(1)
  await expect(sheet).toContainText('Morning! Moving the launch card.')
  await expect(sheet).toContainText('(you)')

  // Someone who has not opened the sheet still sees it waiting for them.
  const peerTrigger = other.getByRole('button', { name: 'Board chat' })
  await expect(peerTrigger).toContainText('1')
  await peerTrigger.click()
  const peerSheet = other.getByRole('complementary', { name: 'Board chat' })
  await expect(peerSheet).toContainText('Morning! Moving the launch card.')
  await peerSheet.getByLabel('Message', { exact: true }).fill('Looking now.')
  await peerSheet.getByRole('button', { name: 'Send message' }).click()
  await expect(sheet).toContainText('Looking now.')

  // The room keeps a window, so a reload does not lose the thread.
  await page.reload()
  await page.getByRole('button', { name: 'Board chat' }).click()
  const reloaded = page.getByRole('complementary', { name: 'Board chat' })
  await expect(reloaded.locator('article')).toHaveCount(2)
  await expect(reloaded).toContainText('Looking now.')

  await reloaded.getByRole('button', { name: 'Close chat' }).click()
  await expect(sheet).toHaveCount(0)
  const restored = required((await columns.boundingBox()) ?? undefined)
  expect(restored.width).toBeCloseTo(wide.width, 0)
  await other.close()
})
