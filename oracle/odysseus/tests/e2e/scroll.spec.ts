import { expect, required, test } from './fixtures'

test('desktop boards keep small horizontal scrolls while cards scroll independently', async ({
  page,
  initial,
  change,
}) => {
  await page.setViewportSize({ width: 800, height: 420 })
  const listId = required(initial.lists[0]).id
  for (let i = 0; i < 10; i++) {
    await change({ type: 'card.create', listId, title: `Task ${i}` })
  }
  await page.goto(`/b/${initial.board.id}`)
  const board = page.getByRole('main', { name: initial.board.title })
  const list = board.locator(`[data-list-id="${listId}"]`)
  const card = list.locator('[data-card-id]').first()
  const add = list.getByRole('button', { name: 'Add a card', exact: true })
  await expect(add).toBeInViewport({ ratio: 1 })
  const addTop = await add.evaluate((el) => el.getBoundingClientRect().top)
  await card.hover()
  await board.evaluate((el) => el.scrollBy(48, 0))
  await expect(board).toHaveJSProperty('scrollLeft', 48)
  const top = await card.evaluate((el) => el.getBoundingClientRect().top)
  await page.mouse.wheel(0, 100)
  await expect.poll(() => card.evaluate((el) => el.getBoundingClientRect().top)).toBeLessThan(top)
  await expect(board).toHaveJSProperty('scrollLeft', 48)
  expect(await add.evaluate((el) => el.getBoundingClientRect().top)).toBe(addTop)
  await add.click()
  const title = list.getByRole('textbox', { name: 'Card title' })
  await expect(title).toBeFocused()
  await title.fill('Another task')
  await title.press('Enter')
  await expect(list.getByRole('button', { name: 'Another task', exact: true })).toBeInViewport()
  await expect(title).toHaveValue('')
  await expect(title).toBeFocused()
  await title.press('Escape')
  await expect(add).toBeInViewport()
})
