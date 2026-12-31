import { newId } from '../../src/client/id'
import { fromPlainText } from '../../src/domain/rich-text'
import { expect, required, test } from './fixtures'

test('completion, undo, hide, archive and restore preserve card order', async ({
  page,
  initial,
  change,
}) => {
  const listId = required(initial.lists[0]).id
  for (const title of ['Prepare brief', 'Review notes']) {
    await change({ type: 'card.create', listId, title })
  }
  await page.goto(`/b/${initial.board.id}`)
  const list = page.locator(`[data-list-id="${listId}"]`)
  const complete = list.getByRole('button', { name: 'Mark Prepare brief complete', exact: true })
  const actions = list.getByRole('button', { name: 'List actions for To do' })
  const first = list.locator('[data-card-id]').first()
  await complete.click()
  await expect(list.getByText('1/2')).toBeVisible()
  await expect(first).toContainText('Prepare brief')
  await page.getByRole('button', { name: 'Undo', exact: true }).click()
  await expect(complete).toBeVisible()
  await complete.click()
  await actions.click()
  await page.getByRole('menuitem', { name: 'Hide completed on board' }).click()
  await expect(first).toContainText('Review notes')
  await page.getByRole('button', { name: 'Clear filters' }).click()
  await actions.click()
  await page.getByRole('menuitem', { name: /Archive completed cards/ }).click()
  await expect(first).toContainText('Review notes')
  await page.reload()
  await expect(first).toContainText('Review notes')
  await page.getByRole('link', { name: 'Archived cards' }).click()
  await expect(page).toHaveURL(new RegExp(`/b/${initial.board.id}/archive$`))
  await page.reload()
  await expect(page.getByRole('heading', { name: /Archived cards/ })).toBeVisible()
  const search = page.getByLabel('Search archived cards')
  await search.fill('nothing')
  await expect(page.getByText('No matching cards.')).toBeVisible()
  await search.fill('brief')
  await page.getByRole('button', { name: 'Restore Prepare brief' }).click()
  await expect(page.getByText('No archived cards')).toBeVisible()
  await page.getByRole('link', { name: `Back to ${initial.board.title}` }).click()
  await expect(first).toContainText('Prepare brief')
  await expect(list.getByRole('button', { name: 'Mark Prepare brief incomplete' })).toBeVisible()
})

test('restore all includes filtered cards across lists and supports cancellation', async ({
  page,
  initial,
  change,
  snapshot,
}) => {
  const ids = initial.lists.slice(0, 3).map((list) => list.id)
  for (const [index, title] of [
    'Prepare launch brief',
    'Review release notes',
    'Schedule the announcement',
    'Approve final artwork',
    'Publish the changelog',
  ].entries()) {
    const listId = required(ids[index % 3])
    const { change: created } = await change({ type: 'card.create', title, listId })
    if (created.kind !== 'card.put') throw new Error('Missing test card')
    await change({
      type: 'card.update',
      id: created.card.id,
      version: created.card.version,
      fields: {
        completed: true,
        ...(index === 2
          ? {
              description: 'Send the final release notes to customers on Tuesday morning.',
              cover: 'tide' as const,
              checklist: [
                { id: newId(), text: 'Confirm the mailing list', done: true },
                { id: newId(), text: 'Check the delivery time', done: false },
              ],
            }
          : {}),
      },
    })
    if (index === 2)
      await change({
        type: 'comment.create',
        cardId: created.card.id,
        body: fromPlainText('The final draft is approved.'),
      })
  }
  for (const id of ids) await change({ type: 'list.archive-completed', id })
  await page.goto(`/b/${initial.board.id}/settings`)
  await page.getByRole('link', { name: 'Archive', exact: true }).click()
  const all = page.getByRole('button', { name: 'Restore all', exact: true })
  await expect(all).toBeVisible()
  await page.getByRole('link', { name: 'Schedule the announcement' }).press('Enter')
  await expect(page).toHaveURL(/archive[?]card=/)
  await page.reload()
  const detail = page.getByRole('dialog', { name: 'Card details' })
  await expect(detail).toContainText('Send the final release notes')
  await expect(detail).toContainText('Confirm the mailing list')
  await expect(detail).toContainText('The final draft is approved.')
  await expect(detail.getByRole('textbox')).toHaveCount(0)
  await detail.getByRole('button', { name: 'Next card' }).click()
  await detail.getByRole('button', { name: 'Previous card' }).click()
  await expect(detail).toContainText('Confirm the mailing list')
  await page.setViewportSize({ width: 360, height: 740 })
  await detail.getByRole('button', { name: 'Comments (1)' }).click()
  await expect(detail.getByText('The final draft is approved.')).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(360)
  await detail.getByRole('button', { name: 'Close', exact: true }).click()
  await page.getByRole('link', { name: 'Approve final artwork' }).click()
  await expect(detail.getByRole('heading', { name: 'Approve final artwork' })).toBeVisible()
  await detail.getByRole('button', { name: 'Close', exact: true }).click()
  await page.getByLabel('Search archived cards').fill('artwork')
  await expect(page.getByText('1 of 5 shown')).toBeVisible()
  await all.click()
  const dialog = page.getByRole('dialog')
  await expect(dialog).toContainText('5 cards')
  await expect(dialog).toContainText('hidden')
  await dialog.getByRole('button', { name: 'Cancel' }).click()
  const before = await snapshot()
  expect(before.cards.filter((card) => card.archivedAt)).toHaveLength(5)
  await all.click()
  await dialog.getByRole('button', { name: 'Restore all' }).click()
  await expect(page.getByText('No archived cards')).toBeVisible()
  const after = await snapshot()
  expect(after.board.revision).toBe(before.board.revision + 1)
  expect(after.cards).toEqual(
    before.cards.map((card) => ({ ...card, archivedAt: undefined, version: card.version + 1 })),
  )
})

test('archive one open card, undo, then restore from the card dialog', async ({
  page,
  initial,
  change,
  snapshot,
}) => {
  const listId = required(initial.lists[0]).id
  await change({ type: 'card.create', title: 'Follow up', listId })
  await change({ type: 'card.create', title: 'Leave open', listId })
  await page.goto(`/b/${initial.board.id}`)
  const open = page.getByRole('button', { name: 'Follow up', exact: true })
  const archive = page.getByRole('button', { name: 'Archive card', exact: true })
  await open.click()
  await archive.click()
  await expect(open).toBeHidden()
  await page.getByRole('button', { name: 'Undo', exact: true }).click()
  await open.click()
  await archive.click()
  await expect(page.getByRole('status').filter({ hasText: 'Card archived' })).toBeVisible()
  await page.getByRole('link', { name: 'Archived cards' }).click()
  await expect(page.getByText('Leave open')).toHaveCount(0)
  await page.getByRole('link', { name: 'Follow up' }).click()
  const dialog = page.getByRole('dialog', { name: 'Card details' })
  await expect(dialog.getByRole('checkbox', { name: 'Complete card' })).not.toBeChecked()
  await dialog.getByRole('button', { name: 'Restore card' }).click()
  await expect(page.getByText('No archived cards')).toBeVisible()
  expect((await snapshot()).cards.every((card) => !card.completed && !card.archivedAt)).toBe(true)
})

test('undo restores the last archive batch and leaves earlier archives alone', async ({
  page,
  initial,
  change,
  snapshot,
}) => {
  const listId = required(initial.lists[0]).id
  for (const title of ['Earlier', 'First', 'Second']) {
    const { change: created } = await change({ type: 'card.create', title, listId })
    if (created.kind !== 'card.put') throw new Error('Missing card')
    await change({
      type: 'card.update',
      id: created.card.id,
      version: created.card.version,
      fields: { completed: true },
    })
    if (title === 'Earlier') await change({ type: 'list.archive-completed', id: listId })
  }
  await page.goto(`/b/${initial.board.id}`)
  await page.getByRole('button', { name: 'List actions for To do' }).click()
  await page.getByRole('menuitem', { name: /Archive completed cards/ }).click()
  await expect(page.getByText('Archived 2 cards')).toBeVisible()
  await page.getByRole('button', { name: 'Undo', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Mark Second incomplete' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Mark First incomplete' })).toBeVisible()
  expect(
    (await snapshot()).cards.filter((card) => card.archivedAt).map((card) => card.title),
  ).toEqual(['Earlier'])
})
