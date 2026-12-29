import { expect, required, test } from './fixtures'

test('the address follows the open card and one Back closes a review session', async ({
  page,
  initial,
  change,
  snapshot,
}) => {
  const listId = required(initial.lists[0]).id
  for (const title of ['Read the brief', 'Edit the copy']) {
    await change({ type: 'card.create', listId, title })
  }
  const cards = (await snapshot()).cards
  const first = required(cards[0])
  const second = required(cards[1])
  const board = `/b/${initial.board.id}`
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  const title = page.getByRole('textbox', { name: 'Title', exact: true })
  await page.goto(board)
  await button(first.title).click()
  await expect(page).toHaveURL(`${board}?card=${first.id}`)
  await button('Next card').click()
  await expect(page).toHaveURL(`${board}?card=${second.id}`)
  await expect(title).toHaveValue(second.title)
  await button('Previous card').click()
  await expect(page).toHaveURL(`${board}?card=${first.id}`)
  await expect(title).toHaveValue(first.title)
  await page.keyboard.press('ArrowRight')
  await expect(page).toHaveURL(`${board}?card=${second.id}`)
  await page.goBack()
  await expect(page).toHaveURL(board)
  await expect(title).toHaveCount(0)
  await page.goForward()
  await expect(title).toHaveValue(second.title)
  await page.reload()
  await expect(title).toHaveValue(second.title)
  await button('Close').click()
  await expect(page).toHaveURL(board)
  await expect(button(second.title)).toBeFocused()
})

test('browser Back protects edits before leaving a card', async ({ page, initial, change }) => {
  const { change: created } = await change({
    type: 'card.create',
    listId: required(initial.lists[0]).id,
    title: 'Publish notes',
  })
  if (created.kind !== 'card.put') throw new Error('Expected a card')
  const board = `/b/${initial.board.id}`
  const title = page.getByRole('textbox', { name: 'Title', exact: true })
  await page.goto(board)
  await page.getByRole('button', { name: 'Publish notes', exact: true }).click()
  await title.fill('Unfinished draft')
  await page.goBack()
  await page.getByRole('button', { name: 'Keep editing' }).click()
  await expect(page).toHaveURL(`${board}?card=${created.card.id}`)
  await expect(title).toHaveValue('Unfinished draft')
  await page.goBack()
  await page.getByRole('button', { name: 'Discard and leave' }).click()
  await expect(page).toHaveURL(board)
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await page.goForward()
  await expect(title).toHaveValue('Publish notes')
})
