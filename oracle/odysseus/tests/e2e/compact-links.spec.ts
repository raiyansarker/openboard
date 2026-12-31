import { expect, required, test } from './fixtures'

test('only YouTube and GitHub become compact links, preserving saved text', async ({
  page,
  initial,
  change,
  snapshot,
}) => {
  await change({ type: 'card.create', title: 'Links', listId: required(initial.lists[0]).id })
  const github = 'https://github.com/alpha/demo/pull/25?view=changes'
  const youtube = 'https://youtu.be/abcdefghijk?t=90'
  const other = 'https://example.org/full/path'
  const text = `Review ${github} and ${youtube}. See ${other}`
  await page.goto(`/b/${initial.board.id}`)
  const card = page.getByRole('button', { name: 'Links', exact: true })
  await card.click()
  const description = page.getByRole('textbox', { name: 'Description', exact: true })
  await description.click()
  await description.evaluate((el, value) => {
    const clipboardData = new DataTransfer()
    clipboardData.setData('text/plain', value)
    el.dispatchEvent(
      new ClipboardEvent('paste', { clipboardData, bubbles: true, cancelable: true }),
    )
  }, text)
  await expect(description.getByRole('link')).toHaveCount(2)
  await expect(description.getByRole('link', { name: /alpha\/demo PR #25/ })).toHaveAttribute(
    'href',
    github,
  )
  await expect(description.getByRole('link', { name: /YouTube/ })).toHaveAttribute('href', youtube)
  await expect(description.getByRole('link', { name: /GitHub/ })).toHaveText('alpha/demo PR #25')
  await expect(description.getByText(other, { exact: false })).toBeVisible()
  const comment = page.getByRole('textbox', { name: 'Comment', exact: true })
  await comment.click()
  await page.keyboard.insertText(youtube)
  await page.getByRole('button', { name: 'Post', exact: true }).click()
  await expect(page.locator('article a')).toHaveAttribute('href', youtube)
  await page.getByRole('button', { name: 'Save changes' }).click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  expect(required((await snapshot()).cards[0]).description).toBe(text)
  await page.reload()
  await card.click()
  await expect(description.getByRole('link')).toHaveCount(2)
  await expect(page.locator('article a')).toHaveText('Video · abcdefghijk')
  await page
    .context()
    .route('https://github.com/**', (route) => route.fulfill({ body: 'Repository' }))
  const opened = page.waitForEvent('popup')
  await description.getByRole('link', { name: /GitHub/ }).click()
  const tab = await opened
  await expect(tab).toHaveURL(github)
  await tab.close()
  await comment.click()
  await page
    .getByRole('group', { name: 'Comment formatting' })
    .getByRole('button', { name: 'Inline code' })
    .click()
  await page.keyboard.insertText(github)
  await expect(comment.locator('code')).toHaveText(github)
  await expect(comment.getByRole('link')).toHaveCount(0)
})
