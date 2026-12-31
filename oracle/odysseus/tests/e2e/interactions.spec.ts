import type { Page } from '@playwright/test'
import { listColors, listIcons } from '../../src/domain/model'
import { expect, required, test, state } from './fixtures'

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const action = (page: Page, name: string) => page.getByRole('menuitem', { name, exact: true })
const choice = (page: Page, name: string) => page.getByRole('menuitemradio', { name, exact: true })

test('list actions and nested pickers work with the keyboard and preserve unrelated edits', async ({
  page,
  initial,
  change,
  snapshot,
}) => {
  await page.goto(`/b/${initial.board.id}`)
  await expect(page.locator('[data-status]')).toHaveAttribute('data-status', 'live')
  const trigger = button(page, 'List actions for To do')
  await trigger.press('ArrowDown')
  await expect(action(page, 'Add card')).toBeFocused()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(page.getByRole('menuitemradio')).toHaveCount(0)
  await page.keyboard.press('ArrowDown')
  await page.keyboard.press('ArrowDown')
  await expect(action(page, 'Hide completed on board')).toBeFocused()
  await page.keyboard.press('ArrowDown')
  await expect(action(page, 'List color')).toBeFocused()
  await page.keyboard.press('ArrowRight')
  await expect(page.getByRole('menuitemradio')).toHaveCount(listColors.length)
  await expect(choice(page, 'gray')).toHaveAttribute('aria-checked', 'true')
  await page.keyboard.press('ArrowRight')
  await page.keyboard.press('ArrowDown')
  await expect(choice(page, 'coral')).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(trigger).toBeFocused()
  await expect.poll(async () => (await snapshot()).lists[0]?.color).toBe('coral')

  await trigger.click()
  await action(page, 'List icon').click()
  await expect(page.getByRole('menuitemradio')).toHaveCount(listIcons.length)
  await page.keyboard.press('Escape')
  await expect(action(page, 'List icon')).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(trigger).toBeFocused()

  await trigger.click()
  await action(page, 'Edit list').click()
  await expect(page.getByLabel('List name')).toBeFocused()
  await expect(page.getByRole('dialog').getByRole('combobox')).toHaveCount(0)
  await expect(page.getByRole('menuitemradio')).toHaveCount(0)
  await page.getByLabel('List name').fill('Ready')
  await button(page, 'List icon').click()
  await choice(page, 'Rocket').click()
  await change({ type: 'list.update', id: required(initial.lists[0]).id, color: 'navy' })
  await button(page, 'Save').click()
  await expect(button(page, 'Ready')).toBeVisible()
  expect((await snapshot()).lists[0]).toMatchObject({
    title: 'Ready',
    icon: 'rocket',
    color: 'navy',
  })

  await button(page, 'List actions for Ready').click()
  await action(page, 'Delete list').click()
  await expect(page.getByRole('dialog', { name: 'Delete list?' })).toBeVisible()
  await button(page, 'Cancel').click()
  await expect(button(page, 'Ready')).toBeVisible()
  await button(page, 'List actions for Ready').click()
  await action(page, 'Add card').click()
  const input = page.getByRole('textbox', { name: 'Card title' })
  await expect(input).toBeFocused()
  await input.fill('First card')
  await button(page, 'Add card').click()
  await expect(button(page, 'First card')).toBeFocused()
})

test('cards stay aligned with their column throughout a drag', async ({
  page,
  initial,
  change,
}) => {
  const first = required(initial.lists[0])
  await change({ type: 'card.create', title: 'Move with the heading', listId: first.id })
  await page.goto(`/b/${initial.board.id}`)
  await page.locator('[data-status=live]').waitFor({ state: 'attached' })
  const column = page.locator(`[data-list-id="${first.id}"]`)
  const start = required((await column.boundingBox()) ?? undefined)
  await page.mouse.move(start.x + 50, start.y + 20)
  await page.mouse.down()
  await page.mouse.move(start.x + start.width + 50, start.y + 20, { steps: 14 })
  await expect(column).toHaveAttribute('data-lifted', 'true')
  const offset = await column.locator('[data-card-id]').evaluate((card) => {
    const heading = card.closest('section')!.querySelector('header')!
    return card.getBoundingClientRect().left - heading.getBoundingClientRect().left
  })
  expect(Math.abs(offset)).toBeLessThan(1)
  await page.mouse.up()
})

test('dragging a heading reorders the whole column, and Escape cancels without a write', async ({
  page,
  browser,
  initial,
  snapshot,
  change,
}) => {
  const first = required(initial.lists[0])
  await change({ type: 'card.create', title: 'Belongs to To do', listId: first.id })
  const peer = await browser.newPage({ storageState: state('peer') })
  await page.goto(`/b/${initial.board.id}`)
  await peer.goto(page.url())
  await expect(page.getByText('2 people online')).toBeVisible()
  const handle = button(page, 'To do')
  const target = button(page, 'In review')
  const start = required((await handle.boundingBox()) ?? undefined)
  const end = required((await target.boundingBox()) ?? undefined)
  await page.mouse.move(start.x + 42, start.y + 14)
  await page.mouse.down()
  await page.mouse.move(end.x + 42, end.y + 14, { steps: 15 })
  await expect
    .poll(async () => (await target.boundingBox())?.x ?? Infinity)
    .toBeLessThan(end.x - 40)
  await page.keyboard.press('Escape')
  await page.mouse.up()
  await expect.poll(async () => (await target.boundingBox())?.x).toBeCloseTo(end.x, 0)
  expect((await snapshot()).board.revision).toBe(1)

  await handle.dragTo(button(page, 'Done'), { steps: 22 })
  const titles = ['In progress', 'In review', 'Done', 'To do']
  await expect.poll(async () => (await snapshot()).lists.map((l) => l.title)).toEqual(titles)
  await expect(peer.getByRole('region').last()).toHaveAccessibleName('To do')
  await expect(peer.getByRole('region').last().getByText('Belongs to To do')).toBeVisible()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await page.reload()
  await expect(page.getByRole('region').last()).toHaveAccessibleName('To do')
  // The server-rendered headings are visible before drag listeners attach.
  await expect(page.locator('[data-status]')).toHaveAttribute('data-status', 'live')
  await handle.dragTo(button(page, 'In progress'), { steps: 22 })
  await expect.poll(async () => (await snapshot()).lists[0]?.id).toBe(first.id)
  expect((await snapshot()).board.revision).toBe(3)
  await peer.close()
})

test('quick entry, navigation and keyboard moves keep focus on the active item', async ({
  page,
  initial,
  snapshot,
}) => {
  await page.goto(`/b/${initial.board.id}`)
  await expect(page.locator('[data-status]')).toHaveAttribute('data-status', 'live')
  await page.keyboard.press('ArrowDown')
  await expect(button(page, 'To do')).toBeFocused()
  await page.keyboard.press('n')
  const input = page.getByRole('textbox', { name: 'Card title', exact: true })
  await expect(input).toBeFocused()
  const form = input.locator('..').locator('..')
  expect((await form.boundingBox())?.height).toBeLessThan(100)
  await expect(button(page, 'Add card')).toBeDisabled()
  await input.fill('Alpha')
  await input.press('Enter')
  await expect(input).toHaveValue('')
  await expect(input).toBeFocused()
  await input.pressSequentially('number b?')
  await expect(input).toHaveValue('number b?')
  await input.press('Shift+Enter')
  await expect(input).toHaveValue('number b?\n')
  await input.fill('Bravo')
  await input.press('Enter')
  await expect(input).toHaveValue('')
  await input.press('Escape')
  await expect(button(page, 'To do')).toBeFocused()
  const a = button(page, 'Alpha')
  const b = button(page, 'Bravo')
  await a.hover()
  await expect(button(page, 'Move Alpha')).toHaveCount(0)
  await page.keyboard.press('ArrowDown')
  await expect(a).toBeFocused()
  await page.keyboard.press('End')
  await expect(b).toBeFocused()
  await page.keyboard.press('Home')
  await expect(a).toBeFocused()
  await page.keyboard.press('Shift+ArrowDown')
  await expect
    .poll(async () => (await snapshot()).cards.map((c) => c.title))
    .toEqual(['Bravo', 'Alpha'])
  // D1 can confirm the write before the client has unlocked the next move.
  await expect(page.getByRole('status').filter({ hasText: 'Alpha moved in To do.' })).toHaveCount(1)
  await expect(a).toBeFocused()
  await page.keyboard.press('ArrowRight')
  await expect(button(page, 'In progress')).toBeFocused()
  await page.keyboard.press('ArrowLeft')
  await page.keyboard.press('ArrowDown')
  await expect(b).toBeFocused()
  await page.keyboard.press('Shift+ArrowRight')
  await expect
    .poll(async () => (await snapshot()).cards.find((c) => c.title === 'Bravo')?.listId)
    .toBe(initial.lists[1]?.id)
  await expect(
    page.getByRole('status').filter({ hasText: 'Bravo moved in In progress.' }),
  ).toHaveCount(1)
  await expect(b).toBeFocused()
  await page.keyboard.press('m')
  await expect(page.getByRole('dialog', { name: 'Move card' })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(b).toBeFocused()
  await page.keyboard.press('ArrowUp')
  await page.keyboard.press('Shift+ArrowLeft')
  await expect.poll(async () => (await snapshot()).lists[0]?.title).toBe('In progress')
  await expect(button(page, 'In progress')).toBeFocused()
  await page.keyboard.press('ArrowDown')
  await page.keyboard.press('Enter')
  await expect(page.getByRole('dialog', { name: 'Card details' })).toBeVisible()
})

test.describe('touch controls', () => {
  test.use({ viewport: { width: 340, height: 710 }, isMobile: true, hasTouch: true })
  test('long pressing a heading scrolls to the last slot and keeps the drop in view', async ({
    page,
    initial,
    snapshot,
  }) => {
    await page.goto(`/b/${initial.board.id}`)
    await page.locator('[data-status=live]').waitFor({ state: 'attached' })
    const main = page.getByRole('main')
    const width = await main.evaluate((node) => node.scrollWidth)
    expect(await main.evaluate((node) => node.clientWidth)).toBeLessThan(width)
    const handle = button(page, 'To do')
    const start = required((await handle.boundingBox()) ?? undefined)
    const session = await page.context().newCDPSession(page)
    const finger = (x: number) => [{ id: 1, x, y: start.y + 14 }]
    await session.send('Input.dispatchTouchEvent', {
      type: 'touchStart',
      touchPoints: finger(start.x + 65),
    })
    await expect(main).toHaveAttribute('data-dragging', 'true')
    await session.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: finger(336) })
    await expect
      .poll(() => main.evaluate((n) => n.scrollLeft + n.clientWidth))
      .toBeGreaterThanOrEqual(width - 1)
    await expect(main).toHaveJSProperty('scrollWidth', width)
    await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
    await session.detach()
    await expect.poll(async () => (await snapshot()).lists.at(-1)?.title).toBe('To do')
    await expect(handle).toBeInViewport({ ratio: 1 })
    await expect(page.getByRole('dialog')).toHaveCount(0)
  })

  test('palettes fit the screen and a list can move without dragging', async ({
    page,
    initial,
    snapshot,
  }) => {
    await page.goto(`/b/${initial.board.id}`)
    const actions = button(page, 'List actions for To do')
    for (const [label, option] of [
      ['List color', 'plum'],
      ['List icon', 'Trophy'],
    ] as const) {
      await actions.tap()
      await action(page, label).tap()
      const grid = page.getByRole('menu', { name: label, exact: true })
      const box = required((await grid.boundingBox()) ?? undefined)
      expect(box.x).toBeGreaterThanOrEqual(0)
      expect(box.x + box.width).toBeLessThanOrEqual(340)
      await choice(page, option).tap()
    }
    await expect
      .poll(async () => (await snapshot()).lists[0])
      .toMatchObject({ icon: 'trophy', color: 'plum' })
    await actions.tap()
    await action(page, 'Move right').tap()
    await expect.poll(async () => (await snapshot()).lists[1]?.title).toBe('To do')
    await expect(button(page, 'To do')).toBeInViewport()
  })
})
