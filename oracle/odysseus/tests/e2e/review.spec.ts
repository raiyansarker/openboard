import type { Page } from '@playwright/test'
import { fromPlainText } from '../../src/domain/rich-text'
import { apiGet, expect, memberId, required, state, test } from './fixtures'

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const textbox = (page: Page, name: string) => page.getByRole('textbox', { name, exact: true })

test('the comment box stays at the top while the thread scrolls on a split or tabbed card', async ({
  page,
  initial,
  change,
}) => {
  const { change: result } = await change({
    type: 'card.create',
    title: 'Review copy',
    listId: required(initial.lists[2]).id,
  })
  if (result.kind !== 'card.put') throw new Error('Missing review card')
  for (let index = 0; index < 6; index++) {
    await change({
      type: 'comment.create',
      cardId: result.card.id,
      body: fromPlainText(`Comment ${index}. ${'Check the layout on small screens. '.repeat(4)}`),
    })
  }
  await page.goto(`/b/${initial.board.id}`)
  await button(page, 'Open 6 comments on Review copy').click()
  const composer = textbox(page, 'Comment')
  const feed = page.getByRole('region', { name: 'Discussion' })
  await expect(feed.getByRole('article')).toHaveCount(6)
  await expect(feed).toBeFocused()
  await expect(textbox(page, 'Title')).toBeVisible()
  await composer.fill('Notes for the copy editor')

  for (const width of [1440, 900, 899, 360]) {
    await page.setViewportSize({ width, height: 680 })
    await expect(page.getByRole('complementary', { name: 'Comments' })).toHaveCSS(
      'background-color',
      'rgb(245, 245, 242)',
    )
    const comment = feed.getByRole('article').first()
    await expect(comment).toHaveCSS('box-shadow', 'none')
    await expect(comment).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)')
    const top = await composer.boundingBox()
    const thread = await feed.boundingBox()
    if (!top || !thread) throw new Error('Expected the composer and discussion')
    expect(top.y + top.height).toBeLessThan(thread.y)
    const scrolled = await feed.evaluate((element) => {
      element.scrollTop = element.scrollHeight
      return element.scrollTop
    })
    expect(scrolled).toBeGreaterThan(0)
    await expect(composer).toBeInViewport({ ratio: 1 })
    expect((await composer.boundingBox())?.y).toEqual(top.y)
  }
  await expect(textbox(page, 'Title')).toBeHidden()
  await button(page, 'Details').click()
  await textbox(page, 'Title').fill('Work in progress')
  await button(page, 'Comments (6)').click()
  await expect(composer).toHaveText('Notes for the copy editor')
  await composer.press('Control+Enter')
  await expect(feed.getByRole('article').first()).toContainText('Notes for the copy editor')
  await expect(feed.getByRole('article').first()).toBeInViewport()
  await expect(composer).toHaveText('')
  await button(page, 'Details').click()
  await expect(textbox(page, 'Title')).toHaveValue('Work in progress')
})

test('reply drafts survive tab changes and stop navigation until posted', async ({
  page,
  initial,
  change,
}) => {
  const listId = required(initial.lists[2]).id
  const { change: result } = await change({ type: 'card.create', title: 'Draft copy', listId })
  if (result.kind !== 'card.put') throw new Error('Missing review card')
  await change({ type: 'card.create', title: 'Ready to print', listId })
  await change({
    type: 'comment.create',
    cardId: result.card.id,
    body: fromPlainText('Please confirm.'),
  })
  await page.setViewportSize({ width: 390, height: 760 })
  await page.goto(`/b/${initial.board.id}`)
  await button(page, 'Open 1 comment on Draft copy').click()
  await button(page, 'React to comment').click()
  await button(page, 'React with 👍').press('Escape')
  await expect(button(page, 'React to comment')).toBeFocused()
  await button(page, 'Reply to Robin').click()
  const reply = textbox(page, 'Reply')
  await expect(reply).toBeFocused()
  await reply.fill('Confirmed')
  await button(page, 'Details').click()
  await button(page, 'Next card').click()
  await expect(page.getByText(/Post or clear/)).toBeVisible()
  await expect(reply).toBeFocused()
  await expect(reply).toHaveText('Confirmed')
  await reply.press('Meta+Enter')
  const posted = page.getByRole('article').getByText('Confirmed', { exact: true })
  await expect(posted).toBeVisible()
  await button(page, '1 reply').click()
  await expect(posted).toBeHidden()
  await button(page, '1 reply').click()
  await expect(posted).toBeVisible()
  await button(page, 'Next card').click()
  await expect(page.getByRole('heading', { name: 'Ready to print' })).toBeVisible()
  await expect(page.getByText('No comments yet.')).toBeVisible()
})

test('cover previews and keyboard label choices change only the card draft', async ({
  page,
  initial,
  change,
  snapshot,
}) => {
  const listId = required(initial.lists[2]).id
  const { change: result } = await change({ type: 'card.create', title: 'Reference', listId })
  if (result.kind !== 'card.put') throw new Error('Missing reference card')
  const { id, version } = result.card
  await change({
    type: 'card.update',
    id,
    version,
    fields: { labels: [{ name: 'Design', color: 'blue' }] },
  })
  await change({ type: 'card.create', title: 'New proposal', listId })
  await page.goto(`/b/${initial.board.id}`)
  await button(page, 'New proposal').click()
  const search = page.getByRole('combobox', { name: 'Find or create a label' })
  await button(page, 'Labels').click()
  await expect(search).toBeFocused()
  await search.fill('design')
  await expect(page.getByRole('option', { name: /Create/ })).toHaveCount(0)
  await search.press('Enter')
  await expect(button(page, 'Remove Design')).toBeVisible()
  await search.press('Escape')
  await expect(button(page, 'Labels')).toBeFocused()
  await button(page, 'Labels').click()
  await search.fill('Editorial')
  await button(page, 'orange').click()
  const preview = page
    .getByRole('option', { name: /Create/ })
    .getByText('Editorial', { exact: true })
  const style = await preview.evaluate((node) => {
    const css = getComputedStyle(node)
    return { fontSize: css.fontSize, height: node.parentElement?.getBoundingClientRect().height }
  })
  await search.press('Enter')
  const added = button(page, 'Remove Editorial')
  await expect(added).toBeVisible()
  await expect(added.getByText('Editorial')).toHaveCSS('font-size', style.fontSize)
  expect((await added.boundingBox())?.height).toBe(style.height)
  expect((await button(page, 'Labels').boundingBox())?.height).toBe(style.height)
  await button(page, 'Cover').click()
  await button(page, 'Choose tide cover').click()
  await button(page, 'Cover').click()
  await button(page, 'Choose fold cover').hover()
  await expect(page.getByRole('img', { name: 'Fold' })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(button(page, 'Cover')).toHaveText('Tide')
  await expect(button(page, 'Previous card')).toBeDisabled()
  expect((await snapshot()).cards[1]).toMatchObject({ labels: [], cover: null })
  await button(page, 'Save changes').click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  expect((await snapshot()).cards[1]).toMatchObject({
    labels: [
      { name: 'Design', color: 'blue' },
      { name: 'Editorial', color: 'orange' },
    ],
    cover: 'tide',
  })
})

test('dragging a checklist item keeps the check and progress attached to it', async ({
  page,
  initial,
  change,
  snapshot,
}) => {
  await change({
    type: 'card.create',
    title: 'Prepare press kit',
    listId: required(initial.lists[2]).id,
  })
  await page.goto(`/b/${initial.board.id}`)
  await button(page, 'Prepare press kit').click()
  await button(page, 'Checklist').click()
  const input = textbox(page, 'New checklist item')
  for (const item of ['Contact editor', 'Review notes', 'Add screenshots']) {
    await input.fill(item)
    await input.press('Enter')
    await expect(input).toBeFocused()
    await expect(input).toBeInViewport()
  }
  await page.getByLabel('Complete Contact editor').check()
  await button(page, 'Reorder Contact editor').dragTo(button(page, 'Reorder Add screenshots'), {
    steps: 12,
  })
  await expect(textbox(page, 'Checklist item 3')).toHaveValue('Contact editor')
  await expect(page.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '1')
  await button(page, 'Save changes').click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  expect((await snapshot()).cards[0]?.checklist).toMatchObject([
    { text: 'Review notes', done: false },
    { text: 'Add screenshots', done: false },
    { text: 'Contact editor', done: true },
  ])
  await expect(page.getByText('1/3')).toBeVisible()
})

test.describe('local calendar', () => {
  test.use({ timezoneId: 'America/Los_Angeles', viewport: { width: 340, height: 700 } })

  test('fits seven aligned days on a phone and saves the selected local day', async ({
    page,
    initial,
    change,
    snapshot,
  }) => {
    await change({
      type: 'card.create',
      title: 'Book flights',
      listId: required(initial.lists[0]).id,
    })
    await page.clock.setFixedTime(new Date('2026-03-09T01:00:00.000Z'))
    await page.goto(`/b/${initial.board.id}`)
    await button(page, 'Book flights').click()
    const date = button(page, 'Due date')
    await date.click()
    const grid = page.getByRole('grid')
    await expect(grid).toBeInViewport({ ratio: 1 })
    const positions = (role: 'columnheader' | 'gridcell') =>
      grid.getByRole(role).evaluateAll((nodes) =>
        nodes.slice(0, 7).map((node) => {
          const { x, y } = node.getBoundingClientRect()
          return { x, y }
        }),
      )
    const days = await positions('gridcell')
    const headers = await positions('columnheader')
    expect(days).toHaveLength(7)
    expect(new Set(days.map(({ y }) => y)).size).toBe(1)
    expect(new Set(days.map(({ x }) => x)).size).toBe(7)
    expect(days.map(({ x }) => x)).toEqual(headers.map(({ x }) => x))
    await expect(grid.getByRole('gridcell', { name: 'Sunday, March 8, 2026' })).toBeFocused()
    await page.keyboard.press('ArrowRight')
    await page.keyboard.press('Enter')
    await expect(date).toHaveText('Tomorrow')
    await button(page, 'Save changes').click()
    await expect(page.getByRole('dialog')).toHaveCount(0)
    expect((await snapshot()).cards[0]?.dueDate).toBe('2026-03-09')
    await expect(page.getByText('Tomorrow', { exact: true })).toBeVisible()
  })
})

test('one person keeps one reaction and a new emoji moves theirs', async ({
  page,
  initial,
  change,
}) => {
  const listId = required(initial.lists[2]).id
  const { change: result } = await change({ type: 'card.create', title: 'Reactions', listId })
  if (result.kind !== 'card.put') throw new Error('Missing review card')
  await change({
    type: 'comment.create',
    cardId: result.card.id,
    body: fromPlainText('Pick one.'),
  })
  await page.goto(`/b/${initial.board.id}`)
  await button(page, 'Open 1 comment on Reactions').click()
  await button(page, 'React to comment').click()
  await button(page, 'React with 👍').click()
  await expect(button(page, '👍 1')).toBeVisible()
  // Saving a reaction refreshes the discussion and closes the picker.
  await button(page, 'React to comment').click()
  await button(page, 'React with ❤️').click()
  await expect(button(page, '❤️ 1')).toBeVisible()
  await expect(button(page, '👍 1')).toHaveCount(0)
  await button(page, 'React to comment').click()
  await button(page, 'React with 👍').click()
  await expect(button(page, '👍 1')).toBeVisible()
  await expect(button(page, '❤️ 1')).toHaveCount(0)
})

test('two members named Robin can react independently across browsers', async ({
  page,
  initial,
  browser,
  change,
  url,
}) => {
  const listId = required(initial.lists[0]).id
  const { change: result } = await change({ type: 'card.create', title: 'Team notes', listId })
  if (result.kind !== 'card.put') throw new Error('Missing card')
  await change({ type: 'comment.create', cardId: result.card.id, body: fromPlainText('Ready?') })
  const peer = await browser.newPage({ storageState: state('peer') })
  try {
    for (const viewer of [page, peer]) {
      await viewer.goto(`/b/${initial.board.id}`)
      await button(viewer, 'Open 1 comment on Team notes').click()
      // The box carries the signed-in identity; there is no name field.
      await expect(viewer.getByLabel('Comment name')).toHaveCount(0)
      await expect(button(viewer, 'Reply to Robin')).toBeVisible()
      await button(viewer, 'React to comment').click()
      await button(viewer, 'React with 👍').click()
    }
    await expect(button(page, '👍 2')).toHaveAttribute('aria-pressed', 'true')
    await expect(button(peer, '👍 2')).toHaveAttribute('aria-pressed', 'true')
    await button(peer, '👍 2').click()
    await expect(button(peer, '👍 1')).toHaveAttribute('aria-pressed', 'false')
    await expect(button(page, '👍 1')).toHaveAttribute('aria-pressed', 'true')
    const response = await apiGet(page.request, `${url}/cards/${result.card.id}/comments`)
    const { items } = await response.json()
    expect(items[0].reactions).toEqual([
      { emoji: '👍', author: 'Robin', memberId: memberId('member') },
    ])
  } finally {
    await peer.close()
  }
})

test('an older reply draft survives new comments and an accidental close', async ({
  initial,
  page,
  change,
}) => {
  const { change: result } = await change({
    type: 'card.create',
    listId: required(initial.lists[0]).id,
    title: 'Thread review',
  })
  if (result.kind !== 'card.put') throw new Error('Missing card')
  const post = (n: number) =>
    change({
      type: 'comment.create',
      cardId: result.card.id,
      body: fromPlainText(`Message ${n}`),
    })
  for (let n = 0; n <= 30; n++) await post(n)
  await page.goto(`/b/${initial.board.id}`)
  await button(page, 'Open 31 comments on Thread review').click()
  await button(page, 'Show earlier comments').click()
  await page
    .getByRole('article')
    .filter({ has: page.getByText('Message 0', { exact: true }) })
    .getByRole('button', { name: 'Reply to Robin' })
    .click()
  const reply = textbox(page, 'Reply')
  await reply.fill('Keep my older draft')
  await post(31)
  await expect(page.getByText('Message 31', { exact: true })).toBeVisible()
  await expect(reply).toHaveText('Keep my older draft')
  await button(page, 'Close').click()
  await expect(button(page, 'Keep editing')).toBeFocused()
  await button(page, 'Keep editing').click()
  await expect(reply).toHaveText('Keep my older draft')
  await reply.press('Meta+Enter')
  await expect(
    page.getByRole('article').getByText('Keep my older draft', { exact: true }),
  ).toBeVisible()
  await textbox(page, 'Title').fill('Unsaved title')
  await page.keyboard.press('Escape')
  await button(page, 'Discard and leave').click()
  await expect(button(page, 'Thread review')).toBeVisible()
  await expect(page.getByRole('dialog')).toHaveCount(0)
})

test('the card accepts several checklist items at once and protects the item limit', async ({
  page,
  initial,
  change,
  snapshot,
}) => {
  await page.setViewportSize({ width: 360, height: 740 })
  await change({ type: 'card.create', title: 'Trip', listId: required(initial.lists[0]).id })
  await page.goto(`/b/${initial.board.id}`)
  await button(page, 'Trip').click()
  await button(page, 'Checklist').click()
  const entry = textbox(page, 'New checklist item')
  await expect(entry).toBeFocused()
  await entry.fill('Passport\n\n Tickets \nAdapter')
  await expect(button(page, 'Add 3 items')).toBeInViewport({ ratio: 1 })
  await button(page, 'Add 3 items').click()
  await expect(textbox(page, 'Checklist item 2')).toHaveValue('Tickets')
  await entry.fill('x\n'.repeat(48))
  await expect(page.getByRole('alert')).toContainText('Only 47')
  await expect(button(page, 'Save changes')).toBeDisabled()
  await entry.press('Escape')
  await expect(entry).toHaveCount(0)
  await button(page, 'Add item').click()
  await entry.fill('Keys')
  await button(page, 'Save changes').click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  expect((await snapshot()).cards[0]?.checklist.map(({ text }) => text)).toEqual([
    'Passport',
    'Tickets',
    'Adapter',
    'Keys',
  ])
})
