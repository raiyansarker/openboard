import { expect, required, test } from './fixtures'

test('appearance previews a demo board while real cards change', async ({
  initial,
  page,
  change,
}) => {
  const listId = required(initial.lists[0]).id
  const { change: result } = await change({ type: 'card.create', title: 'Original notes', listId })
  if (result.kind !== 'card.put') throw new Error('Missing preview card')
  await page.goto(`/b/${initial.board.id}/settings`)
  const preview = page.locator('[data-settings-preview]')
  await expect(preview.getByText('Studio launch')).toBeVisible()
  await expect(preview.getByText('Write the launch email')).toBeVisible()
  await expect(preview.getByText(initial.board.title, { exact: true })).toHaveCount(0)
  await expect(preview.getByText('Original notes')).toHaveCount(0)
  const demoContent = await preview.innerText()
  await expect(preview.getByRole('button')).toHaveCount(0)
  const cross = page.getByRole('button', { name: 'Cross', exact: true })
  await expect(cross).toBeEnabled()
  await cross.press('Enter')
  await expect(cross).toHaveAttribute('aria-pressed', 'true')
  await expect(cross).toBeFocused()
  const image = await preview.evaluate((element) => getComputedStyle(element).backgroundImage)
  expect(image).toMatch(/^repeating-linear-gradient.*url\(/)
  const { id, version } = result.card
  await change({
    type: 'card.update',
    id,
    version,
    fields: { title: 'Updated notes', labels: [{ name: 'Review', color: 'orange' }] },
  })
  await page.setViewportSize({ width: 360, height: 740 })
  const choice = page.getByRole('button', { name: 'Sand', exact: true })
  await choice.scrollIntoViewIfNeeded()
  await choice.click()
  await expect(choice).toHaveAttribute('aria-pressed', 'true')
  await expect(preview).toBeInViewport({ ratio: 1 })
  await expect(preview).toHaveText(demoContent, { useInnerText: true })
  await page.getByRole('link', { name: 'Back to board' }).click()
  await expect(page.getByRole('button', { name: 'Updated notes', exact: true })).toBeVisible()
  await expect(page.locator('[data-board-surface]')).toHaveCSS(
    'background-color',
    'rgb(247, 240, 227)',
  )
})

test('rapid appearance changes preview immediately and save the latest choice per field', async ({
  initial,
  page,
  url,
  snapshot,
}) => {
  await page.goto(`/b/${initial.board.id}/settings`)
  let release!: () => void
  const wait = new Promise<void>((resolve) => {
    release = resolve
  })
  await page.route(`**${url}`, async (route) => {
    if (route.request().method() === 'POST') await wait
    await route.continue()
  })
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  try {
    for (const name of ['Sand', 'Cross', 'Bloom', 'Mist', 'Grid']) {
      await button(name).click()
      await expect(button(name)).toHaveAttribute('aria-pressed', 'true')
    }
    await expect(button('Grid')).toBeFocused()
    expect((await snapshot()).board.revision).toBe(initial.board.revision)
  } finally {
    release()
  }
  await expect
    .poll(async () => (await snapshot()).board)
    .toMatchObject({
      cover: 'bloom',
      tone: 'mist',
      pattern: 'grid',
      revision: initial.board.revision + 2,
    })
  await expect(button('Grid')).toBeFocused()
})
