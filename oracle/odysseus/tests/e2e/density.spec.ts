import { expect, required, test } from './fixtures'

test('display density follows the account across tabs and reloads', async ({
  page,
  initial,
  change,
}) => {
  const listId = required(initial.lists[0]).id
  const { change: created } = await change({
    type: 'card.create',
    listId,
    title: 'Plan release',
    labels: [{ name: 'Design', color: 'blue' }],
    dueDate: '2027-01-04',
  })
  if (created.kind !== 'card.put') throw new Error('Missing test card')
  const description = 'Review the release checklist before publishing.'
  await change({
    type: 'card.update',
    id: created.card.id,
    version: created.card.version,
    fields: { description },
  })
  await change({ type: 'card.create', listId, title: 'Review copy' })
  await change({
    type: 'card.create',
    listId,
    title: 'Choose artwork for the January launch',
    cover: 'tide',
    labels: [
      { name: 'Launch', color: 'orange' },
      { name: 'Brand', color: 'green' },
    ],
  })
  await page.goto(`/b/${initial.board.id}`)
  const card = page.locator(`[data-card-id="${created.card.id}"]`)
  const column = page.locator('[data-list-id]').first()
  await expect(card.getByText(description)).toBeVisible()
  await page.evaluate(() => document.fonts.ready)
  const height = await card.evaluate((el) => el.clientHeight)
  const width = await column.evaluate((el) => el.clientWidth)
  const settings = await page.context().newPage()
  await settings.goto('/settings')
  await expect(settings.getByRole('radio', { name: 'Comfortable' })).toBeChecked()
  const gallery = await page.context().newPage()
  await gallery.goto('/')
  const tile = gallery.locator(`article a[href="/b/${initial.board.id}"]`)
  await expect(tile).toBeVisible()
  await gallery.evaluate(() => document.fonts.ready)
  const dimensions = () => tile.evaluate((el) => [el.clientWidth, el.clientHeight])
  const original = await dimensions()
  await settings.getByText('Compact', { exact: true }).click()
  await expect.poll(() => card.evaluate((el) => el.clientHeight)).toBeLessThan(height)
  await expect.poll(() => column.evaluate((el) => el.clientWidth)).toBeLessThan(width)
  expect(await dimensions()).toEqual(original)
  await gallery.close()
  await expect(card.getByText(description)).toBeHidden()
  await expect(card.getByText('Design')).toBeVisible()
  await page.getByRole('button', { name: 'Search cards' }).click()
  await page.getByRole('searchbox', { name: 'Search this board' }).fill('release checklist')
  await page
    .getByRole('dialog')
    .getByRole('button', { name: /Plan release/ })
    .click()
  await expect(page.getByRole('textbox', { name: 'Description', exact: true })).toContainText(
    description,
  )
  await page.keyboard.press('Escape')
  await settings.goto(`/b/${initial.board.id}/settings`)
  await expect(settings.getByRole('radio', { name: 'Compact' })).toBeChecked()
  await settings.reload()
  await expect(settings.getByRole('radio', { name: 'Compact' })).toBeChecked()
  await settings.setViewportSize({ width: 320, height: 680 })
  expect(await settings.evaluate(() => document.documentElement.scrollWidth)).toBe(320)
  await settings.getByText('Comfortable', { exact: true }).click()
  await expect(card.getByText(description)).toBeVisible()
  await expect.poll(() => card.evaluate((el) => el.clientHeight)).toBe(height)
  await expect.poll(() => column.evaluate((el) => el.clientWidth)).toBe(width)
})
