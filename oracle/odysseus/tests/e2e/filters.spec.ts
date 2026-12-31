import { expect, required, test } from './fixtures'

test('preview matching cards and remove individual filters', async ({ page, initial, change }) => {
  const listId = required(initial.lists[0]).id
  await change({
    type: 'card.create',
    listId,
    title: 'Plan release',
    labels: [
      { name: 'Design', color: 'blue' },
      { name: 'Launch', color: 'orange' },
    ],
    dueDate: '2027-04-01',
  })
  await change({
    type: 'card.create',
    listId,
    title: 'Review copy',
    labels: [{ name: 'Content', color: 'green' }],
  })
  await page.goto(`/b/${initial.board.id}`)
  await page.getByRole('button', { name: 'Filter cards' }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByRole('button', { name: 'Design', exact: true }).click()
  await dialog.getByText('Has a due date').click()
  await expect(dialog.getByText('1 of 2 cards')).toBeVisible()
  await page.setViewportSize({ width: 320, height: 640 })
  await dialog.getByRole('button', { name: 'Apply filters' }).click()
  const active = page.getByRole('group', { name: 'Active filters' })
  await expect(active).toBeVisible()
  await active.getByRole('button', { name: 'Remove Design filter' }).click()
  await expect(active).toHaveText(/Has a due date/)
  await expect(page.getByText('Review copy')).toHaveCount(0)
  await active.getByRole('button', { name: 'Clear filters' }).click()
  await expect(page.getByText('Review copy')).toBeVisible()
})
