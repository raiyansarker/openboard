import { apiGet, apiPost, expect, required, test } from './fixtures'

test('a new card lands with its list, date, cover and labels in one revision', async ({
  initial,
  page,
  snapshot,
}) => {
  await page.setViewportSize({ width: 350, height: 700 })
  await page.goto(`/b/${initial.board.id}`)
  await expect(page.locator('[data-status]')).toHaveAttribute('data-status', 'live')
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  await button('Board tools').click()
  await button('New card').click()
  const title = page.getByRole('textbox', { name: 'Card title' })
  await expect(title).toBeFocused()
  await expect(button('Add card')).toBeDisabled()
  await title.fill('Check illustrations')
  await page.getByRole('combobox', { name: 'List' }).click()
  await page.getByRole('option', { name: 'In review' }).click()
  await button('Due date').click()
  await button('Tomorrow').click()
  await button('Labels').click()
  const labels = page.getByRole('combobox', { name: 'Find or create a label' })
  await labels.fill('Editorial')
  await labels.press('Enter')
  await button('Cover').click()
  await button('Choose orbit cover').click()
  const dialog = page.getByRole('dialog', { name: 'New card' })
  expect(await dialog.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true)
  await expect(button('Add card')).toBeInViewport()
  await button('Add card').click()
  await expect(dialog).toHaveCount(0)
  const list = page.getByRole('region', { name: 'In review' })
  await expect(button('Check illustrations')).toBeFocused()
  await expect(list.getByText('Tomorrow')).toBeVisible()
  await expect(list.getByText('Editorial')).toBeVisible()
  const { cards, board } = await snapshot()
  expect(board.revision).toBe(initial.board.revision + 1)
  expect(cards).toHaveLength(1)
  expect(cards[0]).toMatchObject({
    title: 'Check illustrations',
    listId: required(initial.lists[2]).id,
    version: 1,
    labels: [{ name: 'Editorial', color: 'violet' }],
    cover: 'orbit',
  })
})

test('the new card dialog supports a multiline title, keyboard list selection and immediate editing', async ({
  initial,
  page,
  snapshot,
}) => {
  await page.goto(`/b/${initial.board.id}`)
  await expect(page.locator('[data-status]')).toHaveAttribute('data-status', 'live')
  await page.keyboard.press('n')
  const title = page.getByRole('textbox', { name: 'Card title' })
  await title.fill('Draft')
  await title.press('End')
  await title.press('Shift+Enter')
  await title.pressSequentially('second line')
  await expect(title).toHaveValue('Draft\nsecond line')
  const list = page.getByRole('combobox', { name: 'List' })
  await list.press('Enter')
  await page.keyboard.press('ArrowDown')
  await page.keyboard.press('Enter')
  await expect(list).toContainText('In progress')
  await title.press('Meta+Enter')
  await expect(page.getByRole('textbox', { name: 'Title', exact: true })).toHaveValue(
    'Draft\nsecond line',
  )
  const notes = page.getByRole('textbox', { name: 'Description', exact: true })
  await notes.click()
  await notes.fill('Continue editing')
  await notes.press('Control+Enter')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  const { cards } = await snapshot()
  expect(cards).toHaveLength(1)
  expect(cards[0]).toMatchObject({
    title: 'Draft\nsecond line',
    listId: required(initial.lists[1]).id,
    description: 'Continue editing',
    version: 2,
  })
})

test('invalid new card fields fail before a card or revision is written', async ({
  initial,
  request,
  url,
  snapshot,
}) => {
  const data = { type: 'card.create', listId: required(initial.lists[0]).id, title: 'Invalid' }
  for (const fields of [
    { dueDate: '2026-02-29' },
    { cover: 'unknown' },
    {
      labels: [
        { name: 'UX', color: 'rose' },
        { name: 'ux', color: 'orange' },
      ],
    },
  ]) {
    const response = await apiPost(request, url, { data: { ...data, ...fields } })
    expect(response.status()).toBe(400)
  }
  const { board, cards } = await snapshot()
  expect(board.revision).toBe(initial.board.revision)
  expect(cards).toEqual([])
})

test('a new card carries a photo cover, rejects an oversized one and keeps it through edits', async ({
  initial,
  page,
  snapshot,
}) => {
  await page.goto(`/b/${initial.board.id}`)
  await expect(page.locator('[data-status]')).toHaveAttribute('data-status', 'live')
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  await page.keyboard.press('n')
  const title = page.getByRole('textbox', { name: 'Card title' })
  await title.fill('Photo card')
  // Signature-valid PNG above the 512 KiB limit.
  const header = Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex')
  await page.getByLabel('Card photo').setInputFiles({
    name: 'big.png',
    mimeType: 'image/png',
    buffer: Buffer.concat([header, Buffer.alloc(513 * 1024)]),
  })
  await button('Add card').click()
  await expect(page.getByText('Photo is too large.')).toBeVisible()
  await page.getByLabel('Card photo').setInputFiles({
    name: 'pixel.png',
    mimeType: 'image/png',
    buffer: Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
      'base64',
    ),
  })
  await button('Add card').click()
  const dialog = page.getByRole('dialog', { name: 'New card' })
  await expect(dialog).toHaveCount(0)
  const { cards } = await snapshot()
  const card = cards[0]
  if (!card) throw new Error('Missing photo card')
  expect(card).toMatchObject({ title: 'Photo card', photoCover: expect.any(String) })
  const tile = page.locator(`[data-card-id="${card.id}"]`)
  await expect(tile.locator('img[src*="/photos/"]')).toBeVisible()
  const photo = await apiGet(
    page.request,
    `/api/boards/${initial.board.id}/cards/${card.id}/photos/${card.photoCover}`,
  )
  expect(photo.status()).toBe(200)
  expect(photo.headers()['content-type']).toBe('image/png')
  await button('Photo card').click()
  await page.getByRole('textbox', { name: 'Description' }).fill('Retain the printed artwork')
  await button('Save changes').click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  expect((await apiGet(page.request, photo.url())).status()).toBe(200)
  await page.reload()
  await expect(tile.locator('img')).toHaveJSProperty('naturalWidth', 1)
})
