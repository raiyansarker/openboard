import { expect, required, test } from './fixtures'

test('hovering a member avatar on a card or a comment names the person', async ({
  page,
  initial,
  change,
  snapshot,
}) => {
  await change({
    type: 'card.create',
    listId: required(initial.lists[0]).id,
    title: 'Review the draft',
    assigneeId: 'member',
  })
  const card = required((await snapshot()).cards[0])
  await change({
    type: 'comment.create',
    cardId: card.id,
    body: {
      type: 'doc',
      content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Looks ready.' }] }],
    },
  })
  await page.goto(`/b/${initial.board.id}`)
  const tip = page.locator('[data-slot="hover-card-content"]')
  const tile = page.locator(`[data-card-id="${card.id}"]`)

  // The assignee chip lifts above the title's hit area, so the pointer reaches it.
  await tile.locator('[data-assignee="member"]').hover()
  await expect(tip).toBeVisible()
  await expect(tip).toContainText('Robin')
  await expect(tip).toContainText('Owner')
  await expect(tip).toContainText('member@example.com')

  // The chip keeps the card's own click.
  await tile.locator('[data-assignee="member"]').click()
  await expect(
    page.getByRole('dialog').getByRole('textbox', { name: 'Title', exact: true }),
  ).toHaveValue('Review the draft')
  await page.keyboard.press('Escape')

  // A comment author answers the same question from the discussion.
  await tile.getByRole('button', { name: /Open 1 comment on Review the draft/ }).click()
  const comments = page.getByRole('complementary', { name: 'Comments' })
  await expect(comments).toContainText('Looks ready.')
  await comments.locator('[data-member="member"]').hover()
  await expect(tip).toBeVisible()
  await expect(tip).toContainText('Robin')
  await expect(tip).toContainText('Owner')
  await expect(tip).toContainText('member@example.com')
  // One card serves the board, so a second avatar moves it instead of adding one.
  await expect(tip).toHaveCount(1)
})
