import type { RichDocument } from '../../src/domain/rich-text'
import { expect, memberId, required, test, state } from './fixtures'

test('personal notifications, opt-in settings and My work follow the recipient', async ({
  page,
  browser,
  initial,
  change,
  snapshot,
}) => {
  const peer = await browser.newPage({ storageState: state('peer') })
  const board = initial.board
  const home = '/b/' + board.id
  const title = 'Plan ' + board.title
  const inbox = peer.getByRole('dialog', { name: 'Notifications', exact: true })
  const bell = peer.getByRole('button', { name: 'Notifications', exact: true })
  const current = inbox.getByRole('link').filter({ hasText: board.title })
  await page.goto(home + '/settings')
  await page.getByLabel('Board assignee').click()
  await page.getByRole('option', { name: 'Robin (peer@example.com)' }).click()
  await expect.poll(async () => (await snapshot()).board.assigneeId).toBe(memberId('peer'))
  const { change: result } = await change({
    type: 'card.create',
    listId: required(initial.lists[0]).id,
    title,
    assigneeId: memberId('peer'),
  })
  if (result.kind !== 'card.put') throw new Error('Expected a card')
  const card = result.card
  const body: RichDocument = {
    type: 'doc',
    content: [
      {
        type: 'paragraph',
        content: [{ type: 'mention', attrs: { memberId: memberId('peer'), name: 'Robin' } }],
      },
    ],
  }
  await change({
    type: 'card.update',
    id: card.id,
    version: 1,
    fields: { description: body },
  })
  await change({
    type: 'card.update',
    id: card.id,
    version: 2,
    fields: { description: body, assigneeId: memberId('peer') },
  })
  await change({ type: 'comment.create', cardId: card.id, body })
  await peer.goto('/')
  await bell.click()
  await expect(current).toHaveCount(4)
  await expect(current.filter({ hasText: 'in a description' })).toHaveCount(1)
  await current.filter({ hasText: 'in a comment' }).click()
  await expect(peer.getByRole('dialog').getByRole('article').first()).toBeVisible()
  await peer.goto('/')
  await bell.click()
  await expect(inbox.locator('[data-unread]').filter({ hasText: board.title })).toHaveCount(3)
  await inbox.getByRole('button', { name: 'Mark all as read' }).click()
  await expect(inbox.locator('[data-unread]')).toHaveCount(0)
  await inbox.getByRole('link', { name: 'Notification settings' }).click()
  const mentions = peer.getByRole('switch', { name: 'Email mentions' })
  const assignments = peer.getByRole('switch', { name: 'In-app assignments' })
  await expect(mentions).toHaveAttribute('aria-checked', 'false')
  const emailAssignments = peer.getByRole('switch', { name: 'Email assignments' })
  await expect(emailAssignments).toHaveAttribute('aria-checked', 'false')
  try {
    await emailAssignments.click()
    const assignmentConsent = peer.getByRole('dialog', { name: 'Get assignment emails?' })
    await assignmentConsent.getByRole('button', { name: 'Turn on emails' }).click()
    await expect(emailAssignments).toHaveAttribute('aria-checked', 'true')
    await expect(mentions).toHaveAttribute('aria-checked', 'false')
    await emailAssignments.click()
    await expect(emailAssignments).toHaveAttribute('aria-checked', 'false')
    await mentions.click()
    const consent = peer.getByRole('dialog', { name: 'Get mention emails?' })
    await expect(consent).toContainText('peer@example.com')
    await consent.getByRole('button', { name: 'Keep off' }).click()
    await peer.reload()
    await expect(mentions).toHaveAttribute('aria-checked', 'false')
    await mentions.click()
    await consent.getByRole('button', { name: 'Turn on emails' }).click()
    await expect(mentions).toHaveAttribute('aria-checked', 'true')
    await assignments.click()
    await expect(assignments).toHaveAttribute('aria-checked', 'false')
    await peer.reload()
    await expect(mentions).toHaveAttribute('aria-checked', 'true')
    await expect(assignments).toHaveAttribute('aria-checked', 'false')
    await change({
      type: 'card.create',
      listId: card.listId,
      title: 'Muted ' + board.title,
      assigneeId: memberId('peer'),
    })
    await peer.goto('/')
    await bell.click()
    await expect(current).toHaveCount(4)
    await expect(inbox.getByText('Muted ' + board.title)).toHaveCount(0)
    await peer.keyboard.press('Escape')
    await page.goto(home)
    await page.getByRole('button', { name: 'Board chat' }).click()
    const input = page.getByRole('textbox', { name: 'Message', exact: true })
    await input.click()
    await input.pressSequentially('Hi @pee')
    const picker = page.getByRole('listbox', { name: 'Board members' })
    await expect(picker.getByRole('option')).toHaveCount(1)
    await input.press('Enter')
    await expect(input).toHaveValue('Hi @Robin ')
    await input.press('Enter')
    await expect(page.getByRole('log')).toContainText('Hi @Robin')
    await bell.click()
    await current.filter({ hasText: 'in board chat' }).click({ timeout: 15000 })
    await expect(peer.getByRole('log')).toContainText('Hi @Robin')
    await peer.goto('/')
    await peer.getByRole('main').getByRole('link', { name: 'My work' }).click()
    await expect(peer.getByRole('heading', { name: 'My work' })).toBeVisible()
    await expect(peer.getByRole('region', { name: 'Assigned boards' })).toContainText(board.title)
    await expect(peer.getByRole('link', { name: /Muted Test/ }).first()).toBeVisible()
    await peer.getByRole('button', { name: 'Mark ' + title + ' complete' }).click()
    await expect
      .poll(async () => (await snapshot()).cards.find((c) => c.id === card.id)?.completed)
      .toBe(true)
    await page.goto('/settings/notifications')
    await expect(page.getByRole('switch', { name: 'Email mentions' })).toHaveAttribute(
      'aria-checked',
      'false',
    )
    await page.getByRole('button', { name: 'Notifications', exact: true }).click()
    await expect(
      page.getByRole('dialog', { name: 'Notifications' }).getByText(board.title),
    ).toHaveCount(0)
  } finally {
    await peer.goto('/settings/notifications')
    if ((await emailAssignments.getAttribute('aria-checked')) === 'true')
      await emailAssignments.click()
    await expect(emailAssignments).toHaveAttribute('aria-checked', 'false')
    if ((await assignments.getAttribute('aria-checked')) === 'false') await assignments.click()
    await expect(assignments).toHaveAttribute('aria-checked', 'true')
    if ((await mentions.getAttribute('aria-checked')) === 'true') await mentions.click()
    await expect(mentions).toHaveAttribute('aria-checked', 'false')
    await peer.reload()
    await expect(mentions).toHaveAttribute('aria-checked', 'false')
    await peer.close()
  }
})

test('the board bell opens settings on a phone', async ({ page, initial }) => {
  await page.setViewportSize({ width: 360, height: 720 })
  await page.goto('/b/' + initial.board.id)
  await page.getByRole('button', { name: 'Board tools' }).click()
  await page.getByRole('button', { name: 'Notifications', exact: true }).click()
  const settings = page.getByRole('link', { name: 'Notification settings' })
  await expect(settings).toBeInViewport()
  await settings.click({ timeout: 5000 })
  await expect(page.getByRole('heading', { name: 'Notification settings' })).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(360)
})
