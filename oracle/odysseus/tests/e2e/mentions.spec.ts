import { expect, required, test, state } from './fixtures'

test('mentions in descriptions, comments and replies retain identity and publish as text', async ({
  page,
  initial,
  api,
  browser,
  change,
  snapshot,
}) => {
  const { change: result } = await change({
    type: 'card.create',
    title: 'Discuss release',
    listId: required(initial.lists[0]).id,
  })
  if (result.kind !== 'card.put') throw new Error('Expected card')
  const url = `/b/${initial.board.id}`
  await page.goto(url)
  await page.getByRole('button', { name: 'Discuss release', exact: true }).click()
  const description = page.getByRole('textbox', { name: 'Description', exact: true })
  const picker = page.getByRole('listbox', { name: 'Board members' })
  const peer = picker.getByRole('option', { name: /peer@example.com/ })
  await description.pressSequentially('Check with @pee')
  await expect(peer).toBeVisible()
  await description.press('Escape')
  await expect(picker).toHaveCount(0)
  await expect(description).toBeFocused()
  await description.pressSequentially('r')
  await expect(peer).toBeVisible()
  await description.press('Enter')
  await expect(description.locator('mark')).toHaveText('@Robin')
  await description.pressSequentially('today')
  await page.getByRole('button', { name: 'Mention a member in comment', exact: true }).click()
  await expect(peer).toBeVisible()
  await peer.click()
  const comment = page.getByRole('textbox', { name: 'Comment', exact: true })
  await expect(comment.locator('mark')).toHaveText('@Robin')
  await comment.pressSequentially('can you review?')
  await comment.press('Control+Enter')
  const feed = page.getByRole('region', { name: 'Discussion' })
  await expect(feed.locator('mark')).toHaveText('@Robin')
  await feed.getByRole('button', { name: 'Reply to Robin' }).click()
  const reply = page.getByRole('textbox', { name: 'Reply', exact: true })
  await reply.pressSequentially('@Maya')
  await expect(picker.getByRole('option', { name: /Maya Chen/ })).toBeVisible()
  await reply.press('Tab')
  await reply.press('Control+Enter')
  await expect(feed.locator('mark')).toHaveText(['@Robin', '@Maya Chen'])
  await page.getByRole('button', { name: 'Save changes' }).click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  const saved = required((await snapshot()).cards[0])
  expect(saved.description).toBe('Check with @Robin today')
  expect(saved.descriptionDoc?.content[0]?.content?.[1]).toMatchObject({
    type: 'mention',
    attrs: { name: 'Robin' },
  })
  const other = await browser.newPage({ storageState: state('peer') })
  await other.goto(url)
  await other.getByRole('button', { name: 'Discuss release', exact: true }).click()
  await expect(other.getByTitle('Mentioned you')).toHaveCount(2)
  await other.close()
  await change({ type: 'board.publish', enabled: true })
  const { publicKey: key } = await (await api.get(`/api/boards/${initial.board.id}/sharing`)).json()
  const guest = await browser.newPage({ storageState: { cookies: [], origins: [] } })
  const response = await guest.goto(`/public/${key}`)
  expect(await response?.text()).not.toContain('memberId')
  await guest.getByRole('button', { name: /Discuss release/ }).click()
  await expect(guest.locator('.rich-text').getByText('Check with @Robin today')).toBeVisible()
  await expect(guest.locator('.rich-text').getByText('@Robin can you review?')).toBeVisible()
  await expect(guest.locator('.mention-tag')).toHaveCount(0)
  await guest.close()
})

test('phone mention picker stays in view and names can be deleted as a unit', async ({
  page,
  initial,
  change,
}) => {
  await page.setViewportSize({ width: 375, height: 670 })
  await change({
    type: 'card.create',
    title: 'Mobile review',
    listId: required(initial.lists[0]).id,
  })
  await page.goto(`/b/${initial.board.id}`)
  await page.getByRole('button', { name: 'Mobile review', exact: true }).click()
  await page.getByRole('button', { name: 'Mention a member in description' }).click()
  const picker = page.getByRole('listbox', { name: 'Board members' })
  await expect(picker).toBeInViewport({ ratio: 0.99 })
  await picker.getByRole('option', { name: /Maya Chen/ }).click()
  const editor = page.getByRole('textbox', { name: 'Description', exact: true })
  await expect(editor.locator('mark')).toHaveText('@Maya Chen')
  await editor.press('Backspace')
  await editor.press('Backspace')
  await expect(editor.locator('mark')).toHaveCount(0)
  await expect(editor).toHaveText('')
})
