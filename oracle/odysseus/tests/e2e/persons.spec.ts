import type { RichDocument, RichNode } from '../../src/domain/rich-text'
import { expect, required, test, state, memberId } from './fixtures'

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
    assigneeId: memberId('member'),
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
  await tile.locator(`[data-assignee="${memberId('member')}"]`).hover()
  await expect(tip).toBeVisible()
  await expect(tip).toHaveCSS('background-color', 'rgb(52, 52, 50)')
  await expect(tip).toContainText('Robin')
  await expect(tip).toContainText('Owner')
  await expect(tip).toContainText('member@example.com')

  // The chip keeps the card's own click.
  await tile.locator(`[data-assignee="${memberId('member')}"]`).click()
  await expect(
    page.getByRole('dialog').getByRole('textbox', { name: 'Title', exact: true }),
  ).toHaveValue('Review the draft')
  await page.keyboard.press('Escape')

  // A comment author answers the same question from the discussion.
  await tile.getByRole('button', { name: /Open 1 comment on Review the draft/ }).click()
  const comments = page.getByRole('complementary', { name: 'Comments' })
  await expect(comments).toContainText('Looks ready.')
  await comments.locator(`[data-member="${memberId('member')}"]`).hover()
  await expect(tip).toBeVisible()
  await expect(tip).toContainText('Robin')
  await expect(tip).toContainText('Owner')
  await expect(tip).toContainText('member@example.com')
  // One card serves the board, so a second avatar moves it instead of adding one.
  await expect(tip).toHaveCount(1)
})

test('hovering a mention names the member it points at in a comment or description', async ({
  page,
  initial,
  change,
  snapshot,
}) => {
  const mention = { type: 'mention' as const, attrs: { memberId: memberId('peer'), name: 'Robin' } }
  const doc = (text: string): RichDocument => {
    const content: RichNode[] = [{ type: 'text', text }, mention]
    return { type: 'doc', content: [{ type: 'paragraph', content }] }
  }
  await change({
    type: 'card.create',
    listId: required(initial.lists[0]).id,
    title: 'Mention previews',
  })
  const card = required((await snapshot()).cards[0])
  await change({
    type: 'card.update',
    id: card.id,
    version: 1,
    fields: { description: doc('Ask ') },
  })
  await change({ type: 'comment.create', cardId: card.id, body: doc('Thanks ') })
  await page.goto(`/b/${initial.board.id}`)
  const tip = page.locator('[data-slot="hover-card-content"]')
  const tile = page.locator(`[data-card-id="${card.id}"]`)

  // A comment mention keeps the identity it was posted with.
  await tile.getByRole('button', { name: /Open 1 comment on Mention previews/ }).click()
  const comments = page.getByRole('complementary', { name: 'Comments' })
  await expect(comments).toContainText('Thanks')
  await comments.locator(`[data-mention="${memberId('peer')}"]`).hover()
  await expect(tip).toBeVisible()
  await expect(tip).toContainText('Robin')
  await expect(tip).toContainText('peer@example.com')

  // The description editor renders the same tag while the card is open.
  await page
    .getByRole('textbox', { name: 'Description' })
    .locator(`[data-mention="${memberId('peer')}"]`)
    .hover()
  await expect(tip).toBeVisible()
  await expect(tip).toContainText('peer@example.com')
})

test('hovering a mention in chat names the member', async ({ page, initial, browser }) => {
  const other = await browser.newPage({ storageState: state('peer') })
  await other.goto(`/b/${initial.board.id}`)
  await page.goto(`/b/${initial.board.id}`)
  await expect(page.locator('[data-status] [data-avatar]')).toHaveCount(2)
  await expect(page.locator('[data-status]')).toHaveAttribute('data-status', 'live')
  const tip = page.locator('[data-slot="hover-card-content"]')
  await page.getByRole('button', { name: 'Board chat' }).click()
  const input = page.getByRole('textbox', { name: 'Message', exact: true })
  const picker = page.getByRole('listbox', { name: 'Board members' })
  await input.click()
  await input.fill('Hi @pee')
  await expect(picker.getByRole('option')).toHaveCount(1, { timeout: 15000 })
  await input.press('Enter')
  await expect(input).toHaveValue('Hi @Robin ')
  await page.getByRole('button', { name: 'Send message' }).click()
  const log = page.getByRole('log', { name: 'Messages' })
  await expect(log).toContainText('Hi @Robin')
  await log.locator(`[data-mention="${memberId('peer')}"]`).hover()
  await expect(tip).toBeVisible()
  await expect(tip).toContainText('Robin')
  await expect(tip).toContainText('peer@example.com')
  await other.close()
})
