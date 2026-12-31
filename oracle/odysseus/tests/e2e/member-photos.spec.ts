import { fromPlainText } from '../../src/domain/rich-text'
import { apiGet, apiPost, expect, memberId, required, test } from './fixtures'

test('profile photos identify comment authors even without assignments, then follow assignment', async ({
  change,
  initial,
  page,
  request,
  url,
}) => {
  const { change: result } = await change({
    type: 'card.create',
    listId: required(initial.lists[0]).id,
    title: 'Photo review',
  })
  if (result.kind !== 'card.put') throw new Error('Expected a new card')
  const cardId = result.card.id
  // The author is the person signed in, and the server reads it from the
  // session rather than the command.
  const comment = {
    type: 'comment.create',
    cardId,
    body: fromPlainText('Looks good.'),
  } as const
  const forged = await apiPost(request, url, {
    data: { ...comment, memberId: memberId('peer') },
  })
  expect(forged.status()).toBe(400)
  await change(comment)
  const response = await apiGet(request, `${url}/cards/${cardId}/comments`)
  expect(await response.json()).toMatchObject({
    items: [{ author: 'Robin', memberId: memberId('member') }],
  })

  await page.goto(`/b/${initial.board.id}`)
  const title = page.getByRole('button', { name: 'Photo review', exact: true })
  await title.click()
  const thread = page.getByRole('region', { name: 'Discussion' })
  const photo = thread.getByRole('article').locator('img')
  await expect(photo).toHaveAttribute('src', '/covers/tide.svg')
  await expect
    .poll(() => photo.evaluate((node: HTMLImageElement) => node.naturalWidth))
    .toBeGreaterThan(0)

  const assignee = page.getByRole('button', { name: 'Assignee', exact: true })
  await assignee.click()
  const choice = page.getByRole('button', { name: /peer@example/ })
  await expect(choice.locator('img')).toHaveAttribute('src', '/covers/bloom.svg')
  await choice.click()
  await page.keyboard.press('Escape')
  await expect(assignee.locator('img')).toHaveAttribute('src', '/covers/bloom.svg')
  await page.getByRole('button', { name: 'Save changes', exact: true }).click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(page.getByRole('article').locator('img')).toHaveAttribute('src', '/covers/bloom.svg')
})
