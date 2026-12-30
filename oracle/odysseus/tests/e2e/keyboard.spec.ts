import type { Page } from '@playwright/test'
import { expect, required, test } from './fixtures'

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const textbox = (page: Page, name: string) => page.getByRole('textbox', { name, exact: true })

test('review keys follow the filter, leave text editing alone and restore focus to the last card', async ({
  page,
  initial,
  change,
}) => {
  const listId = required(initial.lists[2]).id
  for (const title of ['First', 'Hidden', 'Last']) {
    const { change: result } = await change({ type: 'card.create', title, listId })
    if (result.kind !== 'card.put') throw new Error('Missing review card')
    if (title === 'Hidden') {
      const { id, version } = result.card
      await change({ type: 'card.update', id, version, fields: { completed: true } })
    }
  }
  await page.goto(`/b/${initial.board.id}`)
  await expect(page.locator('[data-status]')).toHaveAttribute('data-status', 'live')
  await button(page, 'Filter cards').click()
  await page.getByRole('combobox', { name: 'Completion' }).click()
  await page.getByRole('option', { name: 'Incomplete' }).click()
  await button(page, 'Apply filters').click()
  const title = textbox(page, 'Title')
  const comment = textbox(page, 'Comment')
  await button(page, 'First').press('Enter')
  await expect(page.getByRole('navigation', { name: 'Browse cards' })).toHaveText('1 of 2')
  await page.keyboard.press('ArrowRight')
  await expect(title).toHaveValue('Last')
  await expect(button(page, 'Next card')).toBeDisabled()
  await page.keyboard.press('ArrowLeft')
  await expect(title).toHaveValue('First')
  await title.press('End')
  await title.press('ArrowLeft')
  await title.press('ArrowRight')
  await expect(title).toHaveValue('First')
  await expect(title).toBeFocused()
  await button(page, 'Next card').click()
  await expect(title).toHaveValue('Last')
  await page.keyboard.press('c')
  await expect(comment).toBeFocused()
  await comment.pressSequentially('n b m ? c')
  await comment.press('ArrowLeft')
  await expect(comment).toHaveText('n b m ? c')
  await expect(title).toHaveValue('Last')
  await comment.press('Escape')
  await expect(comment).not.toBeFocused()
  await page.keyboard.press('ArrowLeft')
  await expect(comment).toBeFocused()
  await expect(comment).toHaveText('n b m ? c')
  await comment.press('Control+Enter')
  await expect(page.getByRole('dialog').getByRole('article')).toContainText('n b m ? c')
  await expect(title).toHaveValue('Last')
  await page.keyboard.press('Escape')
  await expect(button(page, 'Last')).toBeFocused()
  await page.keyboard.press('c')
  await expect(comment).toBeFocused()
  await expect(comment).toHaveText('')
})

test('Enter adds once, modified Enter opens, and keyboard submission stays in its own form', async ({
  page,
  initial,
  snapshot,
}) => {
  await page.goto(`/b/${initial.board.id}`)
  await expect(page.locator('[data-status]')).toHaveAttribute('data-status', 'live')
  await button(page, 'In review').press('n')
  const input = textbox(page, 'Card title')
  await input.fill('One at a time')
  await input.dispatchEvent('keydown', { key: 'Enter', code: 'Enter', repeat: true })
  await expect(input).toHaveValue('One at a time')
  await input.press('Enter')
  await expect(input).toHaveValue('')
  await input.fill('Open me')
  await input.press('Control+Enter')
  const title = textbox(page, 'Title')
  await expect(title).toHaveValue('Open me')
  await expect(input).toHaveCount(0)
  const description = textbox(page, 'Description')
  await description.fill('Unexpected shortcuts should leave this alone.')
  await description.press('Control+Shift+Enter')
  await expect(description).toBeFocused()
  await expect(title).toHaveValue('Open me')
  const composer = textbox(page, 'Comment')
  await composer.fill('Keep this draft')
  await button(page, 'Save and move').click()
  await expect(composer).toBeFocused()
  await expect(composer).toHaveText('Keep this draft')
  await composer.press('Meta+Enter')
  await expect(page.getByRole('dialog').getByRole('article')).toContainText('Keep this draft')
  expect((await snapshot()).cards[1]).toMatchObject({ description: '', commentCount: 1 })
  await description.press('Control+Enter')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(button(page, 'Open me')).toBeFocused()
  const { cards } = await snapshot()
  expect(cards.map((card) => card.title)).toEqual(['One at a time', 'Open me'])
  expect(cards[1]?.description).toContain('Unexpected shortcuts should leave this alone.')
})

test('composition, consumed keys and extra modifiers do not launch commands or submit drafts', async ({
  page,
  initial,
  change,
  snapshot,
}) => {
  const listId = required(initial.lists[0]).id
  await change({ type: 'card.create', title: 'Translate', listId })
  await page.goto(`/b/${initial.board.id}`)
  await expect(page.locator('[data-status]')).toHaveAttribute('data-status', 'live')
  const card = button(page, 'Translate')
  await card.focus()
  await card.dispatchEvent('keydown', { key: 'n', code: 'KeyN', isComposing: true })
  await card.dispatchEvent('keydown', { key: 'b', code: 'KeyB', keyCode: 229 })
  await card.dispatchEvent('keydown', {
    key: 'ArrowRight',
    code: 'ArrowRight',
    altKey: true,
    isComposing: true,
  })
  await card.dispatchEvent('keydown', {
    key: 'ArrowRight',
    code: 'ArrowRight',
    shiftKey: true,
    repeat: true,
  })
  await card.evaluate((element) => {
    const key = new KeyboardEvent('keydown', { key: 'c', bubbles: true, cancelable: true })
    key.preventDefault()
    element.dispatchEvent(key)
  })
  await expect(card).toBeFocused()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(textbox(page, 'Card title')).toHaveCount(0)
  await card.press('n')
  const input = textbox(page, 'Card title')
  await input.fill('東京')
  await input.dispatchEvent('keydown', { key: 'Enter', code: 'Enter', isComposing: true })
  await input.dispatchEvent('keydown', { key: 'Enter', code: 'Enter', keyCode: 229, ctrlKey: true })
  await input.dispatchEvent('keydown', { key: 'Escape', code: 'Escape', isComposing: true })
  await expect(input).toBeFocused()
  await expect(input).toHaveValue('東京')
  await input.press('Escape')
  await expect(card).toBeFocused()
  await card.press('Enter')
  const title = textbox(page, 'Title')
  await title.fill('こんにちは')
  await title.dispatchEvent('keydown', {
    key: 'Enter',
    code: 'Enter',
    isComposing: true,
    metaKey: true,
  })
  await expect(title).toHaveValue('こんにちは')
  await button(page, 'Labels').click()
  const search = page.getByRole('combobox')
  await search.pressSequentially('new')
  await search.press('ArrowLeft')
  await expect(search).toHaveValue('new')
  await search.press('Escape')
  await expect(button(page, 'Labels')).toBeFocused()
  await expect(title).toHaveValue('こんにちは')
  const { cards } = await snapshot()
  expect(cards).toHaveLength(1)
  expect(cards[0]).toMatchObject({ title: 'Translate', listId, version: 1 })
})

test('board switcher and card search only navigate unmodified results', async ({
  page,
  initial,
  change,
}) => {
  const listId = required(initial.lists[0]).id
  await change({ type: 'card.create', title: 'Find this', listId })
  await page.goto(`/b/${initial.board.id}`)
  await expect(page.locator('[data-status]')).toHaveAttribute('data-status', 'live')
  await page.keyboard.press('b')
  const current = page.getByRole('link', { name: initial.board.title, exact: true })
  await expect(current).toBeFocused()
  await current.press('Shift+ArrowUp')
  await expect(current).toBeFocused()
  await current.press('ArrowUp')
  await expect(page.getByRole('button', { name: 'Create board', exact: true })).toBeFocused()
  await page.keyboard.press('Escape')
  const trigger = page.getByRole('button', { name: /Switch boards/ })
  await expect(trigger).toBeFocused()
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await trigger.press('Enter')
  await expect(current).toBeFocused()
  await page.mouse.click(8, 8)
  await expect(trigger).toHaveAttribute('aria-expanded', 'false')
  await page.keyboard.press('Meta+k')
  const search = page.getByRole('searchbox')
  await search.fill('find')
  await search.dispatchEvent('keydown', { key: 'Enter', code: 'Enter', isComposing: true })
  await expect(search).toBeFocused()
  await search.press('Enter')
  await expect(textbox(page, 'Title')).toHaveValue('Find this')
})

test('single-key shortcuts can be turned off without losing navigation or search', async ({
  page,
  initial,
  change,
}) => {
  await change({
    type: 'card.create',
    title: 'Use the keyboard',
    listId: required(initial.lists[0]).id,
  })
  await page.goto(`/b/${initial.board.id}`)
  await expect(page.locator('[data-status]')).toHaveAttribute('data-status', 'live')
  await page.keyboard.press('Shift+?')
  const toggle = page.getByRole('checkbox', { name: /Single-key shortcuts/ })
  await toggle.uncheck()
  await page.keyboard.press('Escape')
  await page.reload()
  await expect(page.locator('[data-status]')).toHaveAttribute('data-status', 'live')
  const card = button(page, 'Use the keyboard')
  await card.focus()
  for (const key of ['b', 'n', 'c', 'm', 'Shift+?']) {
    await page.keyboard.press(key)
    await expect(card).toBeFocused()
  }
  await page.keyboard.press('ArrowUp')
  await expect(button(page, 'To do')).toBeFocused()
  await page.keyboard.press('Control+k')
  await expect(page.getByRole('searchbox')).toBeFocused()
  await page.keyboard.press('Escape')
  await button(page, 'Help & shortcuts').click()
  await expect(toggle).not.toBeChecked()
  await toggle.check()
  await page.keyboard.press('Escape')
  await card.press('c')
  await expect(textbox(page, 'Comment')).toBeFocused()
})

test('phone tools support keyboard dismissal and scroll to the last landscape action', async ({
  page,
  initial,
}) => {
  await page.setViewportSize({ width: 640, height: 320 })
  await page.goto(`/b/${initial.board.id}`)
  await expect(page.locator('[data-status]')).toHaveAttribute('data-status', 'live')
  const trigger = button(page, 'Board tools')
  const rail = page.getByRole('navigation', { name: 'Board actions' })
  await trigger.press('Enter')
  await expect(rail).toBeVisible()
  await page.keyboard.press('Tab')
  await expect(rail.getByRole('link', { name: 'Workspace home' })).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(trigger).toBeFocused()
  await expect(rail).toBeHidden()
  await trigger.click()
  await rail.getByRole('button', { name: 'Help & shortcuts' }).focus()
  await expect(rail.getByRole('button', { name: 'Help & shortcuts' })).toBeInViewport()
  await page.keyboard.press('Tab')
  await expect(rail).toBeHidden()
  await expect(page.getByRole('button', { name: /Switch boards/ })).toBeFocused()
  await trigger.click()
  await page.setViewportSize({ width: 1000, height: 650 })
  await expect(rail).toBeVisible()
  await page.setViewportSize({ width: 360, height: 740 })
  await expect(rail).toBeHidden()
  await page.getByRole('button', { name: /Switch boards/ }).click()
  await expect(trigger).toBeHidden()
  await page.keyboard.press('Escape')
  await expect(trigger).toBeVisible()
})
