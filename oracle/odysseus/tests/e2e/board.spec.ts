import type { Locator, Page } from '@playwright/test'
import { apiGet, apiPost, expect, required, state, test } from './fixtures'

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })

// Cards rise and glide into place after they mount, so measure only once a
// box has held still for a beat.
async function settle(locator: Locator) {
  await expect
    .poll(async () => {
      const first = await locator.boundingBox()
      await new Promise((resolve) => setTimeout(resolve, 80))
      const second = await locator.boundingBox()
      if (!first || !second) return Number.NaN
      return Math.round(Math.abs(first.x - second.x) + Math.abs(first.y - second.y))
    })
    .toBe(0)
}

async function addCard(page: Page, title: string, list = 'To do') {
  await button(page, `Add card to ${list}`).click()
  const input = page.getByRole('textbox', { name: 'Card title', exact: true })
  await input.fill(title)
  await input.press('Enter')
  const card = button(page, title)
  await expect(card).toBeVisible()
  // New cards fade in; wait for that to finish so measurements stay stable.
  await expect(card).toHaveCSS('opacity', '1')
  await settle(card)
}

test('two independent browsers edit, move and resync without refreshing', async ({
  page,
  initial,
  browser,
  snapshot,
}) => {
  const peer = await browser.newPage({ storageState: state('peer') })
  const failures: string[] = []
  for (const viewer of [page, peer]) {
    viewer.on('pageerror', (error) => failures.push(error.message))
    viewer.on('console', (message) => {
      if (message.type() === 'error') failures.push(message.text())
    })
  }
  const path = `/b/${initial.board.id}`
  await page.goto(path)
  await expect(page.locator('[data-status]')).toHaveAttribute('data-status', 'live')
  await peer.goto(page.url())
  await expect(page.getByText('2 people online')).toBeVisible()

  await addCard(page, 'Build the prototype')
  await expect(button(peer, 'Build the prototype')).toBeVisible()
  await button(peer, 'Build the prototype').click()
  await peer
    .getByRole('textbox', { name: 'Description', exact: true })
    .fill('Uncommitted collaborator notes')

  await button(page, 'Build the prototype').click()
  await page.getByLabel('Title', { exact: true }).fill('Test prototype')
  await page.getByRole('textbox', { name: 'Description', exact: true }).fill('Check small screens')
  await page.getByRole('button', { name: 'Due date', exact: true }).click()
  await page.getByRole('button', { name: 'Next week' }).click()
  await button(page, 'Labels').click()
  await page.getByLabel('Find or create a label').fill('Design')
  await page.getByRole('option', { name: /Create/ }).click()
  await button(page, 'Cover').click()
  await button(page, 'Choose tide cover').click()
  await button(page, 'Checklist').click()
  await page.getByLabel('New checklist item').fill('Mobile')
  await button(page, 'Add item').click()
  await page.getByLabel('Complete Mobile').check()
  await button(page, 'Save changes').click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(button(peer, 'Save changes')).toBeDisabled()
  await expect(peer.getByRole('textbox', { name: 'Description', exact: true })).toHaveText(
    'Uncommitted collaborator notes',
  )
  await button(peer, 'Reload latest card').click()
  await expect(peer.getByRole('textbox', { name: 'Description', exact: true })).toHaveText(
    'Check small screens',
  )
  await button(peer, 'Move card').click()
  await peer.getByRole('combobox', { name: 'Destination list' }).click()
  await peer.getByRole('option', { name: 'In progress' }).click()
  await button(peer, 'Move card').click()
  const doing = page.getByRole('region', { name: 'In progress' })
  await expect(doing.getByText('Test prototype')).toBeVisible()
  await expect(doing.getByText('1/1')).toBeVisible()
  await expect(doing.getByText('Design')).toBeVisible()

  await peer.context().setOffline(true)
  await expect(page.locator('[data-status]')).toHaveAttribute('data-status', 'live')
  await addCard(page, 'Missed while disconnected')
  await button(page, 'Mark Test prototype complete').click()
  await peer.context().setOffline(false)
  await expect(button(peer, 'Missed while disconnected')).toBeVisible()
  await expect(button(peer, 'Mark Test prototype incomplete')).toBeVisible()
  await peer.close()
  await expect(page.locator('[data-status]')).toHaveAttribute('data-status', 'live')
  const { cards } = await snapshot()
  expect(cards.find((card) => card.title === 'Test prototype')).toMatchObject({
    description: 'Check small screens',
    cover: 'tide',
    completed: true,
    listId: initial.lists[1]?.id,
  })
  await page.reload()
  await expect(button(page, 'Mark Test prototype incomplete')).toBeVisible()
  expect(failures).toEqual([])
})

test('pointer drops are constrained to the requested slot, including an empty list', async ({
  initial,
  page,
  snapshot,
}) => {
  await page.goto(`/b/${initial.board.id}`)
  await expect(page.locator('[data-status]')).toHaveAttribute('data-status', 'live')
  await addCard(page, 'Alpha')
  await addCard(page, 'Charlie')
  await addCard(page, 'Bravo', 'In progress')
  await button(page, 'Bravo').dragTo(button(page, 'Charlie'), {
    targetPosition: { x: 70, y: 14 },
    steps: 12,
  })
  await expect
    .poll(async () => (await snapshot()).cards.map((c) => c.title))
    .toEqual(['Alpha', 'Bravo', 'Charlie'])
  const done = page.getByRole('region', { name: 'Done' })
  await button(page, 'Alpha').dragTo(done.getByRole('button', { name: 'Add a card' }), {
    steps: 18,
  })
  await expect(done.getByText('Alpha')).toBeVisible()
  await expect
    .poll(async () => (await snapshot()).cards.find((c) => c.title === 'Alpha')?.listId)
    .toBe(required(initial.lists[3]).id)
})

test('create a blank board, add lists and cards, reorder, filter and delete', async ({
  page,
  initial,
  request,
}) => {
  await page.goto(`/b/${initial.board.id}`)
  await button(page, 'All boards').click()
  await button(page, 'Create board').click()
  await expect(page.getByRole('heading', { name: /^New board in Stone/ })).toBeVisible()
  const title = `Blank ${crypto.randomUUID().slice(0, 8)}`
  await page.getByLabel('Board name').fill(title)
  await page.getByLabel('Start with four workflow lists').uncheck()
  await button(page, 'Create board').click()
  await expect(page.getByRole('heading', { name: 'Add your first list' })).toBeVisible()
  const id = new URL(page.url()).pathname.split('/').at(-1)
  try {
    await button(page, 'Add a list').click()
    await page.getByLabel('List name').fill('Inbox')
    await button(page, 'Add list').click()
    await addCard(page, 'Look me up', 'Inbox')
    await button(page, 'New list').click()
    await page.getByLabel('List name').fill('Waiting')
    await button(page, 'Add list').click()
    await button(page, 'List actions for Waiting').click()
    await page.getByRole('menuitem', { name: 'Move left' }).click()
    await expect(page.getByRole('region').first()).toHaveAccessibleName('Waiting')
    await button(page, 'Filter cards').click()
    await page.getByRole('combobox', { name: 'Completion' }).click()
    await page.getByRole('option', { name: 'Complete', exact: true }).click()
    await button(page, 'Apply filters').click()
    await expect(button(page, 'Look me up')).toHaveCount(0)
    await button(page, 'Clear filters').click()
    await page.keyboard.press('Control+k')
    await page.getByRole('searchbox').fill('look')
    await page.getByRole('searchbox').press('ArrowDown')
    await expect(page.getByRole('dialog').getByRole('button', { name: /Look me up/ })).toBeFocused()
    await page.keyboard.press('Enter')
    await button(page, 'Delete card').click()
    await button(page, 'Delete card').click()
    await expect(button(page, 'Look me up')).toHaveCount(0)
    await page.getByRole('link', { name: 'Board settings' }).click()
    await expect(page).toHaveURL(new RegExp(`/b/${id}/settings$`))
    await page.getByLabel('Board name').fill('Renamed')
    await button(page, 'Save name').click()
    await expect
      .poll(async () => (await (await apiGet(request, `/api/boards/${id}`)).json()).board.title)
      .toBe('Renamed')
    await button(page, 'Delete board').click()
    await button(page, 'Delete for good').click()
    await expect.poll(async () => (await apiGet(request, `/api/boards/${id}`)).status()).toBe(404)
  } finally {
    await apiPost(request, `/api/boards/${id}`, { data: { type: 'board.delete' } })
  }
})

test('phone layout has a collapsible rail and usable card editor', async ({
  page,
  initial,
  snapshot,
}) => {
  await page.setViewportSize({ width: 375, height: 730 })
  await page.goto(`/b/${initial.board.id}`)
  await button(page, 'Board tools').click()
  await button(page, 'New card').click()
  await page.getByLabel('Card title').fill('Mobile task')
  await button(page, 'Add card').click()
  await button(page, 'Mobile task').click()
  await expect(page.getByRole('dialog')).toBeVisible()
  expect(await page.getByRole('dialog').evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(
    true,
  )
  await button(page, 'Move card').click()
  await page.getByRole('combobox', { name: 'Destination list' }).click()
  await page.getByRole('option', { name: 'Done', exact: true }).click()
  await button(page, 'Move card').click()
  await expect.poll(async () => (await snapshot()).cards[0]?.listId).toBe(initial.lists[3]?.id)
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(
    true,
  )
  await button(page, 'Share board').click()
  await expect(button(page, 'Copy link')).toBeVisible()
})

test('rich descriptions and live formatted comments are independent', async ({
  page,
  initial,
  browser,
  snapshot,
}) => {
  const other = await browser.newPage({ storageState: state('peer') })
  await page.goto(`/b/${initial.board.id}`)
  await addCard(page, 'Test discussion')
  await other.goto(page.url())
  await expect(page.getByText('2 people online')).toBeVisible()
  await button(page, 'Test discussion').click()
  await button(other, 'Test discussion').click()
  const dialog = page.getByRole('dialog')
  const description = page.getByRole('textbox', { name: 'Description', exact: true })
  const toolbar = page.getByRole('group', { name: 'Description formatting' })
  await expect(toolbar.getByRole('button')).toHaveCount(9)
  const bounds = required((await dialog.boundingBox()) ?? undefined)
  expect(bounds.width).toBeGreaterThan(bounds.height)
  const right = required(
    (await page.getByRole('complementary', { name: 'Comments' }).boundingBox()) ?? undefined,
  )
  expect(right.x).toBeGreaterThan(bounds.x + bounds.width / 2)

  await description.click()
  await toolbar.getByRole('button', { name: 'Bold' }).click()
  await page.keyboard.type('Bold text')
  await toolbar.getByRole('button', { name: 'Bold' }).click()
  await page.keyboard.press('Enter')
  await toolbar.getByRole('button', { name: 'Numbered list' }).click()
  await page.keyboard.type('First step')
  await expect(description.locator('strong')).toHaveText('Bold text')
  await expect(description.locator('li')).toHaveText('First step')

  const composer = other.getByRole('textbox', { name: 'Comment', exact: true })
  await composer.click()
  await other
    .getByRole('group', { name: 'Comment formatting' })
    .getByRole('button', { name: 'Italic' })
    .click()
  await other.keyboard.type('One more idea')
  await button(other, 'Post').click()
  await expect(dialog.locator('article em')).toHaveText('One more idea')
  await expect(button(page, 'Save changes')).toBeEnabled()
  await expect(description.locator('strong')).toHaveText('Bold text')
  await button(page, 'Save changes').click()
  await expect(dialog).toHaveCount(0)
  const saved = required((await snapshot()).cards[0])
  expect(saved).toMatchObject({ commentCount: 1, version: 2, description: 'Bold text\nFirst step' })
  await page.reload()
  await button(page, 'Test discussion').click()
  await expect(description.locator('strong')).toHaveText('Bold text')
  await expect(description.locator('li')).toHaveText('First step')
  await expect(page.getByText('Add a description…')).toHaveCount(0)
  await expect(dialog.locator('article em')).toHaveText('One more idea')
  await expect(button(page, 'Delete comment')).toHaveCount(0)
  await button(other, 'Delete comment').click()
  await button(other, 'Delete for everyone').click()
  await expect(page.getByText('No comments yet.')).toBeVisible()
  await expect(other.getByText('No comments yet.')).toBeVisible()
  await other.close()
})

test('other cards make room while the pointer is down and cancel restores the original order', async ({
  page,
  initial,
  snapshot,
}) => {
  await page.goto(`/b/${initial.board.id}`)
  await addCard(page, 'Pick me up')
  await addCard(page, 'Moves aside', 'In progress')
  const origin = required((await button(page, 'Pick me up').boundingBox()) ?? undefined)
  const sibling = button(page, 'Moves aside')
  await settle(sibling)
  const start = required((await sibling.boundingBox()) ?? undefined)
  await page.mouse.move(origin.x + 50, origin.y + 20)
  await page.mouse.down()
  await page.mouse.move(start.x + 80, start.y + 14, { steps: 24 })
  await expect.poll(async () => (await sibling.boundingBox())?.y ?? 0).toBeGreaterThan(start.y + 40)
  await expect(
    page.getByRole('region', { name: 'In progress' }).locator('[data-card-id]'),
  ).toHaveCount(2)
  expect((await snapshot()).board.revision).toBe(2)
  await page.keyboard.press('Escape')
  await page.mouse.up()
  await expect.poll(async () => (await sibling.boundingBox())?.y ?? 0).toBeCloseTo(start.y, 0)
  expect((await snapshot()).board.revision).toBe(2)
})

test('lists without an icon fall back to a stage mark, not a colour chip', async ({
  page,
  initial,
  change,
}) => {
  await page.goto(`/b/${initial.board.id}`)
  for (const list of initial.lists) {
    await change({ type: 'list.update', id: list.id, icon: 'none', color: 'plum' })
  }
  const marks = page.locator('[data-list-id] header [data-mark]')
  await expect(marks).toHaveCount(initial.lists.length)
  await expect
    .poll(async () => marks.evaluateAll((nodes) => nodes.map((n) => n.getAttribute('data-mark'))))
    .toEqual(['empty', 'quarter', 'half', 'check'])
})

test('the signed-in identity replaces a legacy browser profile and wears its photo', async ({
  page,
  initial,
  browser,
}) => {
  const legacy = { id: '11111111-1111-4111-8111-111111111111', name: 'Ada', color: 'violet' }
  await page.addInitScript((profile) => {
    localStorage.setItem('openboard:profile', JSON.stringify(profile))
  }, legacy)
  await page.goto(`/b/${initial.board.id}`)
  const guest = await browser.newPage({ storageState: state('peer') })
  await guest.goto(`/b/${initial.board.id}`)
  const own = page.locator('[data-status] [data-avatar][title*="you"]')
  await expect(own).toHaveAttribute('title', 'Robin (you)')
  // Presence carries names only; the scoped roster supplies the photo.
  await expect(own.locator('img')).toHaveAttribute('src', '/covers/tide.svg')
  // Violet is a pale list tint; the fallback chip must repaint with a deep hue.
  const background = await own.evaluate((node) => getComputedStyle(node).backgroundColor)
  expect(background).not.toBe('rgb(218, 202, 250)')
  await guest.close()
})

test('multiple tabs share one presence while members with the same name stay distinct', async ({
  page,
  initial,
  browser,
}) => {
  const other = await browser.newPage({ storageState: state('peer') })
  const guest = await browser.newPage()
  await guest.goto(`/b/${initial.board.id}`)
  await page.goto(`/b/${initial.board.id}`)
  await expect(guest.locator('[data-status]')).toHaveAttribute('data-status', 'live')
  await expect(page.locator('[data-status]')).toHaveAttribute('data-status', 'live')
  await other.goto(page.url())
  const chips = page.locator('[data-status] [data-avatar]')
  await expect(chips).toHaveCount(2)
  await expect(page.getByText('2 people online')).toBeVisible()
  const hues = await chips.evaluateAll((nodes) => nodes.map((n) => n.getAttribute('data-avatar')))
  expect(new Set(hues).size).toBe(2)
  await other.close()
  await expect(chips).toHaveCount(0)
  await guest.close()
})

test('a presence card follows the pointer and names the person behind it', async ({
  page,
  initial,
  browser,
}) => {
  const other = await browser.newPage({ storageState: state('peer') })
  await other.goto(`/b/${initial.board.id}`)
  await page.goto(`/b/${initial.board.id}`)
  const chips = page.locator('[data-status] [data-avatar]')
  await expect(chips).toHaveCount(2)
  const first = required((await chips.nth(0).boundingBox()) ?? undefined)
  const second = required((await chips.nth(1).boundingBox()) ?? undefined)
  const card = page.locator('[data-slot="hover-card-content"]')
  await chips.nth(0).hover()
  await expect(card).toBeVisible()
  // Owners see the address that identifies a teammate.
  await expect(card).toContainText('member@example.com')
  await expect(card).toContainText('Owner')
  const left = required((await card.boundingBox()) ?? undefined)
  // The same card moves to the next avatar instead of a second card opening.
  await chips.nth(1).hover()
  await expect.poll(async () => (await card.boundingBox())?.x ?? 0).toBeGreaterThan(left.x)
  await expect(card).toHaveCount(1)
  // Nothing under the pointer shifts while the card is open.
  expect(await chips.nth(0).boundingBox()).toEqual(first)
  expect(await chips.nth(1).boundingBox()).toEqual(second)

  // A teammate sees the same card, with the address and role it names. Their
  // own chip sorts first, so the owner is the second one.
  const guest = other.locator('[data-status] [data-avatar]').nth(1)
  await guest.hover()
  const guestCard = other.locator('[data-slot="hover-card-content"]')
  await expect(guestCard).toBeVisible()
  await expect(guestCard).toContainText('Owner')
  await expect(guestCard).toContainText('member@example.com')
  await other.close()
})

test('four people online collapse to two chips and a count', async ({ page, initial, browser }) => {
  const sessions = [state('peer'), state('links-presence'), state('directory-presence')]
  const extra = []
  for (const storageState of sessions) {
    const context = await browser.newContext({ storageState })
    const page_ = await context.newPage()
    await page_.goto(`/b/${initial.board.id}`)
    extra.push(context)
  }
  await page.goto(`/b/${initial.board.id}`)
  const chips = page.locator('[data-status] [data-avatar]')
  await expect(chips).toHaveCount(2, { timeout: 20000 })
  await expect(page.locator('[data-status]')).toContainText('+2')
  await expect(page.getByText('4 people online')).toBeAttached()
  for (const context of extra) await context.close()
})

test('presence stays visible on a phone', async ({ page, initial, browser }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  const peer = await browser.newPage({ storageState: state('peer') })
  await peer.goto(`/b/${initial.board.id}`)
  await page.goto(`/b/${initial.board.id}`)
  const chips = page.locator('[data-status] [data-avatar]')
  await expect(chips).toHaveCount(2)
  await expect(chips.first()).toBeVisible()
  // The header shares its row with the share button, so the stack shrinks
  // rather than disappearing.
  const box = required((await chips.first().boundingBox()) ?? undefined)
  expect(box.width).toBeLessThan(24)
  await expect(page.getByText('2 people online')).toBeAttached()
  await peer.close()
})

test('a dropped socket stays silent until it is really waiting', async ({ page, initial }) => {
  await page.goto(`/b/${initial.board.id}`)
  const status = page.locator('[data-status]')
  await expect(status).toHaveAttribute('data-status', 'live')
  await page.context().setOffline(true)
  await expect(status).not.toHaveAttribute('data-status', 'live')
  // The flash the word must never produce: text at the moment the socket drops.
  expect(await status.innerText()).toBe('')
  await expect(status).toHaveText('Reconnecting…', { timeout: 5000 })
  await page.context().setOffline(false)
  await expect(status).toHaveAttribute('data-status', 'live')
  await expect(status).toHaveText('')
})

test('board design applies from settings and paints every viewer', async ({
  page,
  initial,
  snapshot,
  browser,
}) => {
  await page.goto(`/b/${initial.board.id}`)
  const peer = await browser.newPage({ storageState: state('peer') })
  await peer.goto(`/b/${initial.board.id}`)
  await page.getByRole('link', { name: 'Board settings' }).click()
  await expect(page.getByLabel('Board name')).toHaveValue(initial.board.title)
  await page.getByRole('button', { name: 'Sand', exact: true }).click()
  await page.getByRole('button', { name: 'Grid', exact: true }).click()
  await page.getByRole('button', { name: 'Bloom', exact: true }).click()
  await expect
    .poll(async () => (await snapshot()).board)
    .toMatchObject({ tone: 'sand', pattern: 'grid', cover: 'bloom' })
  // The picture reaches the board wash and the switcher thumbnail.
  await expect
    .poll(() =>
      peer.evaluate(
        () =>
          getComputedStyle(document.querySelector('[data-board-surface]') as HTMLElement)
            .backgroundImage,
      ),
    )
    .toContain('/covers/bloom.svg')
  await page.getByRole('link', { name: 'Back to board', exact: true }).click()
  await button(page, 'All boards').click()
  await expect(page.locator('img[src="/covers/bloom.svg"]').first()).toBeVisible()
  // The open board repaints from the socket, without a reload.
  await expect
    .poll(() =>
      peer.evaluate(
        () =>
          getComputedStyle(document.querySelector('[data-board-surface]') as HTMLElement)
            .backgroundColor,
      ),
    )
    .toBe('rgb(247, 240, 227)')
  await expect(page.getByRole('button', { name: 'To do', exact: true })).toBeVisible()
  await peer.close()
})

test('the rail help sheet opens and a card still moves by keyboard', async ({
  page,
  initial,
  snapshot,
}) => {
  await page.goto(`/b/${initial.board.id}`)
  await addCard(page, 'Teach me')
  const card = button(page, 'Teach me')
  await card.focus()
  await button(page, 'Help & shortcuts').click()
  await expect(page.getByRole('dialog', { name: 'Using OpenBoard' })).toBeVisible()
  await expect(page.getByRole('dialog').getByText('Save a card or comment')).toBeVisible()
  await page.keyboard.press('Escape')
  await card.focus()
  await page.keyboard.press('Shift+ArrowRight')
  await expect
    .poll(async () => (await snapshot()).cards.find((c) => c.title === 'Teach me')?.listId)
    .toBe(initial.lists[1]?.id)
  await expect(
    page.getByRole('region', { name: 'In progress' }).getByText('Teach me'),
  ).toBeVisible()
})

test('the card editor saves with the keyboard shortcut', async ({ page, initial, snapshot }) => {
  await page.goto(`/b/${initial.board.id}`)
  await addCard(page, 'Shortcut card')
  await button(page, 'Shortcut card').click()
  const title = page.getByLabel('Title', { exact: true })
  await title.fill('Saved without a click')
  await page.keyboard.press('Meta+Enter')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect
    .poll(async () => (await snapshot()).cards.some((c) => c.title === 'Saved without a click'))
    .toBe(true)
})

const pixel = {
  name: 'pixel.png',
  mimeType: 'image/png',
  buffer: Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
    'base64',
  ),
}

test('a board picture can be uploaded and swapped for a preset', async ({
  page,
  initial,
  snapshot,
}) => {
  await page.goto(`/b/${initial.board.id}/settings`)
  await page.getByLabel('Upload a board picture').setInputFiles(pixel)
  await expect.poll(async () => (await snapshot()).board.coverVersion).toEqual(expect.any(Number))
  await expect
    .poll(() =>
      page
        .locator('[data-settings-preview]')
        .evaluate((node) => getComputedStyle(node).backgroundImage),
    )
    .toContain('/api/boards/')
  const picture = await apiGet(page.request, `/api/boards/${initial.board.id}/cover`)
  expect(picture.status()).toBe(200)
  expect(picture.headers()['content-type']).toBe('image/png')
  await page.getByRole('button', { name: 'Use a preset' }).click()
  await expect.poll(async () => (await snapshot()).board.coverVersion).toBeNull()
  await expect(page.getByRole('button', { name: 'Use a preset' })).toHaveCount(0)
})

test('alt and a side arrow hops between lists without walking cards', async ({ page, initial }) => {
  await page.goto(`/b/${initial.board.id}`)
  await addCard(page, 'First stop')
  await addCard(page, 'Second stop', 'In progress')
  await button(page, 'First stop').focus()
  await page.keyboard.press('Alt+ArrowRight')
  await expect(button(page, 'In progress')).toBeFocused()
  await page.keyboard.press('Alt+ArrowRight')
  await expect(button(page, 'In review')).toBeFocused()
  await page.keyboard.press('Alt+ArrowLeft')
  await expect(button(page, 'In progress')).toBeFocused()
})

test('the checklist shows progress and reorders from the keyboard', async ({ page, initial }) => {
  await page.goto(`/b/${initial.board.id}`)
  await addCard(page, 'Packing')
  await button(page, 'Packing').click()
  await button(page, 'Checklist').click()
  const entry = page.getByLabel('New checklist item')
  await entry.fill('Passport')
  await entry.press('Enter')
  await expect(entry).toBeFocused()
  await entry.fill('Tickets')
  await entry.press('Enter')
  const progress = page.getByRole('progressbar', { name: 'Checklist progress' })
  await expect(progress).toHaveAttribute('aria-valuenow', '0')
  await page.getByLabel('Complete Passport').check()
  await expect(progress).toHaveAttribute('aria-valuenow', '1')
  const first = page.getByLabel('Checklist item 1')
  await first.focus()
  await page.keyboard.press('Alt+ArrowDown')
  await expect(page.getByLabel('Checklist item 1')).toHaveValue('Tickets')
})

test('the due date popover offers shortcuts and a calendar', async ({
  page,
  initial,
  snapshot,
}) => {
  await page.goto(`/b/${initial.board.id}`)
  await addCard(page, 'Ship it')
  await button(page, 'Ship it').click()
  const trigger = page.getByRole('button', { name: 'Due date', exact: true })
  await expect(trigger).toHaveText('No date')
  await trigger.click()
  await page.getByRole('button', { name: 'Tomorrow' }).click()
  await expect(trigger).toHaveText('Tomorrow')
  await page.getByRole('button', { name: 'Clear due date' }).click()
  await expect(trigger).toHaveText('No date')
  await trigger.click()
  await page.getByRole('button', { name: 'Next week' }).click()
  await button(page, 'Save changes').click()
  await expect
    .poll(async () => (await snapshot()).cards.find((c) => c.title === 'Ship it')?.dueDate)
    .toMatch(/^\d{4}-\d{2}-\d{2}$/)
})

test('a comment takes a reaction and toggles it off again', async ({
  page,
  initial,
  change,
  snapshot,
}) => {
  const card = await change({
    type: 'card.create',
    title: 'React here',
    listId: required(initial.lists[0]).id,
  })
  const cardId = card.change.kind === 'card.put' ? card.change.card.id : ''
  // The author is the person signed in; the command carries only the body.
  await change({
    type: 'comment.create',
    cardId,
    body: {
      type: 'doc',
      content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Nice work' }] }],
    },
  })
  await page.goto(`/b/${initial.board.id}`)
  await button(page, 'React here').click()
  const sheet = page.getByRole('dialog')
  await expect(sheet).toBeVisible()
  await sheet.getByRole('button', { name: 'React to comment' }).first().click()
  await sheet.getByRole('button', { name: 'React with 👍' }).click()
  const chip = sheet.getByRole('button', { name: '👍 1' })
  await expect(chip).toBeVisible()
  await expect(chip).toHaveAttribute('aria-pressed', 'true')
  await expect
    .poll(async () => (await snapshot()).cards.find((c) => c.title === 'React here')?.commentCount)
    .toBe(1)
  await chip.click()
  await expect(sheet.getByRole('button', { name: /^👍/ })).toHaveCount(0)
})

test('a reply survives deletion of its parent comment', async ({
  page,
  initial,
  change,
  snapshot,
}) => {
  const card = await change({
    type: 'card.create',
    title: 'Thread here',
    listId: required(initial.lists[0]).id,
  })
  const cardId = card.change.kind === 'card.put' ? card.change.card.id : ''
  // The author is the person signed in; the command carries only the body.
  await change({
    type: 'comment.create',
    cardId,
    body: {
      type: 'doc',
      content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Nice work' }] }],
    },
  })
  await page.goto(`/b/${initial.board.id}`)
  await button(page, 'Thread here').click()
  const sheet = page.getByRole('dialog')
  await sheet.getByRole('button', { name: /^Reply to Robin/ }).click()
  await sheet.getByRole('textbox', { name: 'Reply' }).click()
  await page.keyboard.type('On it')
  await sheet.getByRole('button', { name: 'Reply', exact: true }).click()
  await expect(sheet.getByText('On it')).toBeVisible()
  const count = async () =>
    (await snapshot()).cards.find((c) => c.title === 'Thread here')?.commentCount
  await expect.poll(count).toBe(2)
  await sheet.getByRole('button', { name: 'Delete comment' }).first().click()
  await sheet.getByRole('button', { name: 'Delete for everyone' }).click()
  await expect.poll(count).toBe(1)
  await expect(sheet.getByText('Nice work')).toHaveCount(0)
  await expect(sheet.getByText('On it')).toBeVisible()
})

test('long board names keep the phone switcher centered and reachable', async ({
  page,
  initial,
  change,
}) => {
  const title = 'Long title '.repeat(9).trim()
  await change({ type: 'board.rename', title })
  await page.setViewportSize({ width: 320, height: 568 })
  await page.goto(`/b/${initial.board.id}`)
  await expect(page.locator('[data-status]')).toHaveAttribute('data-status', 'live')
  const trigger = button(page, `Switch boards, current board: ${title}`)
  await trigger.click()
  const picker = page.getByRole('navigation', { name: 'Boards by organization' })
  await expect(picker.getByRole('link', { name: title })).toBeVisible()
  for (const item of [trigger, picker]) {
    const rect = required((await item.boundingBox()) ?? undefined)
    expect(Math.abs(rect.x + rect.width / 2 - 160)).toBeLessThan(2)
    expect(rect.width).toBeLessThan(320)
  }
  await picker.getByRole('button', { name: 'Back to organizations' }).click()
  await expect(picker.locator('button[aria-pressed=true]')).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(trigger).toBeFocused()
})

test('inline formatting persists in descriptions and comments', async ({
  page,
  initial,
  change,
}) => {
  await change({
    type: 'card.create',
    title: 'Review release',
    listId: required(initial.lists[0]).id,
  })
  await page.goto(`/b/${initial.board.id}`)
  await button(page, 'Review release').click()
  const description = page.getByRole('textbox', { name: 'Description', exact: true })
  const tools = page.getByRole('group', { name: 'Description formatting' })
  const tool = (name: string) => tools.getByRole('button', { name, exact: true })
  await description.click()
  await tool('Underline').click()
  await tool('Highlight').click()
  await page.keyboard.type('Important')
  await tool('Clear text formatting').click()
  await page.keyboard.type(' update')
  await expect(description.locator('u')).toHaveText('Important')
  await expect(description.locator('mark')).toHaveText('Important')
  await page.getByRole('textbox', { name: 'Comment', exact: true }).click()
  await page
    .getByRole('group', { name: 'Comment formatting' })
    .getByRole('button', { name: 'Inline code' })
    .click()
  await page.keyboard.type('bun run check')
  await button(page, 'Post').click()
  await expect(page.locator('article code')).toHaveText('bun run check')
  await button(page, 'Save changes').click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await page.reload()
  await button(page, 'Review release').click()
  await expect(description.locator('u')).toHaveText('Important')
  await expect(description.locator('mark')).toHaveText('Important')
  await expect(page.locator('article code')).toHaveText('bun run check')
})
