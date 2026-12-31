import { newId } from '../../src/client/id'
import type { Page } from '@playwright/test'
import { apiPost, expect, memberId, required, state, teamId, test } from './fixtures'

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })

test('pick a teammate on mobile and change the assignee while both people filter the board', async ({
  initial,
  page,
  browser,
  snapshot,
  change,
}) => {
  const peer = await browser.newPage({ storageState: state('peer') })
  try {
    const path = `/b/${initial.board.id}`
    await page.setViewportSize({ width: 320, height: 640 })
    await Promise.all([page.goto(path), peer.goto(path)])
    for (const tab of [page, peer])
      await expect(tab.locator('[data-status]')).toHaveAttribute('data-status', 'live')
    await button(peer, 'Filter cards').click()
    await button(peer, 'Assignee').click()
    await peer.getByRole('button', { name: /Assigned to me.*peer@example/ }).click()
    await button(peer, 'Apply filters').click()
    await page.keyboard.press('n')
    await page.getByLabel('Card title').fill('Prepare the playlist')
    await button(page, 'Assignee').click()
    const find = page.getByRole('searchbox', { name: 'Find a teammate' })
    await expect(find).toBeFocused()
    await find.fill('Robin')
    await expect(page.getByRole('button', { name: /Robin.*@example/ })).toHaveCount(3)
    await find.fill('unknown@')
    await expect(page.getByText('No matching teammates.')).toBeVisible()
    await find.fill('peer@')
    await expect(page.getByRole('button', { name: /peer@example/ })).toBeInViewport()
    await find.press('Enter')
    await expect(find).toBeVisible()
    await find.fill('')
    const teammate = page.getByRole('button', { name: /member@example/ })
    await teammate.click()
    await expect(teammate).toHaveAttribute('aria-pressed', 'true')
    await teammate.click()
    await expect(teammate).toHaveAttribute('aria-pressed', 'false')
    await page.keyboard.press('Escape')
    await expect(button(page, 'Assignee')).toContainText('Robin')
    await button(page, 'Add card').click()
    const title = button(peer, 'Prepare the playlist')
    await expect(title).toBeVisible()
    const card = required((await snapshot()).cards[0])
    expect(card.assigneeId).toBe(memberId('peer'))
    await change({
      type: 'card.move',
      id: card.id,
      listId: required(initial.lists[1]).id,
      beforeId: null,
    })
    await expect(peer.getByRole('region', { name: 'In progress' })).toContainText(
      'Assigned to Robin',
    )
    await title.click()
    await button(peer, 'Assignee').click()
    const member = peer.getByRole('button', { name: /member@example/ })
    await member.click()
    await expect(member).toHaveAttribute('aria-pressed', 'true')
    await peer.keyboard.press('Escape')
    await button(peer, 'Save changes').click()
    await expect
      .poll(async () => (await snapshot()).cards[0]?.assigneeIds)
      .toEqual([memberId('peer'), memberId('member')])
    await expect(title).toBeVisible()
    await page.reload()
    await expect(page.locator('[data-assignee]')).toHaveCount(2)
    await title.click()
    await button(peer, 'Assignee').click()
    const self = peer.getByRole('button', { name: /peer@example/ })
    await expect(self).toHaveAttribute('aria-pressed', 'true')
    await self.click()
    await expect(self).toHaveAttribute('aria-pressed', 'false')
    await peer.keyboard.press('Escape')
    await button(peer, 'Save changes').click()
    await expect(title).toHaveCount(0)
    await expect.poll(async () => (await snapshot()).cards[0]?.assigneeId).toBe(memberId('member'))
    await page.reload()
    await expect(page.getByRole('article')).toContainText('Assigned to Robin')
    await page.keyboard.press('Control+k')
    await page.getByRole('searchbox', { name: 'Search this board' }).fill('Robin')
    await page.getByRole('button', { name: /Prepare the playlist.*Robin/ }).click()
    await button(page, 'Assignee').click()
    await button(page, 'Unassigned').click()
    await button(page, 'Save changes').click()
    await expect.poll(async () => (await snapshot()).cards[0]?.assigneeId).toBeNull()
    await button(peer, 'Clear filters').click()
    await button(peer, 'Filter cards').click()
    await button(peer, 'Assignee').click()
    await button(peer, 'Unassigned').click()
    await button(peer, 'Apply filters').click()
    await expect(title).toBeVisible()
    await expect(peer.getByRole('article')).not.toContainText('Assigned to')
  } finally {
    await peer.close()
  }
})

test('out-of-team assignments fail without moving the board revision', async ({
  initial,
  request,
  url,
  change,
  snapshot,
}) => {
  const create = {
    type: 'card.create',
    listId: required(initial.lists[0]).id,
    title: 'Sketch',
  } as const
  for (const [id, status] of [
    [memberId('peer', 'three'), 409],
    ['missing', 409],
    ['  ', 400],
  ] as const) {
    const response = await apiPost(request, url, { data: { ...create, assigneeId: id } })
    expect(response.status(), await response.text()).toBe(status)
  }
  expect((await snapshot()).board.revision).toBe(0)
  const event = await change({ ...create, assigneeId: memberId('member') })
  expect(JSON.stringify(event)).not.toContain('@example.com')
  const card = required((await snapshot()).cards[0])
  const response = await apiPost(request, url, {
    data: {
      type: 'card.update',
      id: card.id,
      version: 1,
      fields: { assigneeId: memberId('peer', 'three') },
    },
  })
  expect(response.status()).toBe(409)
  expect(await snapshot()).toMatchObject({
    board: { revision: 1 },
    cards: [{ assigneeId: memberId('member'), version: 1 }],
  })
})

test('a former member can be replaced without blocking edits to existing cards', async ({
  initial,
  change,
  snapshot,
  page,
  browser,
}) => {
  await change({
    type: 'card.create',
    listId: required(initial.lists[0]).id,
    title: 'Keep this work',
    assigneeId: memberId('departing'),
  })
  const path = `/b/${initial.board.id}`
  await page.goto(path)
  await expect(page.getByRole('article')).toContainText('Eli Baker')
  const roster = `/organizations/${teamId('one')}/settings?section=Members`
  await page.goto(roster)
  await button(page, '1 open card for departing@example.com').click()
  const work = page.getByRole('dialog', { name: 'Open cards' })
  await expect(work).toContainText(initial.board.title)
  await expect(work).toContainText('Keep this work')
  await page.keyboard.press('Escape')
  await button(page, 'Remove departing@example.com').click()
  await expect(page.getByRole('dialog')).toContainText('1 open card will show')
  await button(page, 'Cancel').click()
  const other = await browser.newPage({ storageState: state('departing') })
  try {
    const response = await apiPost(other.request, `/api/organizations/${teamId('one')}/leave`)
    expect(response.ok()).toBe(true)
  } finally {
    await other.close()
  }
  await page.reload()
  await button(page, 'Review cards').click()
  await work.getByRole('link', { name: /Keep this work/ }).click()
  await expect(button(page, 'Assignee')).toContainText('Former member')
  await page.getByRole('textbox', { name: 'Title', exact: true }).fill('Retain history')
  await button(page, 'Save changes').click()
  await button(page, 'Retain history').click()
  await button(page, 'Assignee').click()
  await expect(page.getByRole('button', { name: /departing@example/ })).toHaveCount(0)
  await button(page, 'Remove former member').click()
  await page.getByRole('button', { name: /member@example/ }).click()
  await page.keyboard.press('Escape')
  await button(page, 'Save changes').click()
  await expect(page.getByRole('article')).toContainText('Assigned to Robin')
  expect((await snapshot()).cards[0]).toMatchObject({ version: 3, assigneeId: memberId('member') })
  await page.goto(roster)
  await expect(page.getByRole('button', { name: /open cards? for member@example/ })).toBeVisible()
  await expect(button(page, 'Review cards')).toHaveCount(0)
})

test('the completion control leaves the full card width available for metadata and avatars', async ({
  initial,
  page,
  change,
}) => {
  const title = 'Invite teammates by email domain instead of CSV'
  const { change: created } = await change({
    type: 'card.create',
    listId: required(initial.lists[0]).id,
    title,
    dueDate: '2027-01-15',
    description: 'Customer request',
    labels: [{ name: 'feature', color: 'blue' }],
    assigneeIds: [memberId('member'), memberId('peer')],
  })
  if (created.kind !== 'card.put') throw new Error('Missing card')
  await change({
    type: 'card.update',
    id: created.card.id,
    version: created.card.version,
    fields: {
      checklist: [
        { id: newId(), text: 'Draft', done: true },
        { id: newId(), text: 'Review', done: false },
      ],
    },
  })
  await page.goto('/b/' + initial.board.id)
  const card = page.locator('[data-card-id="' + created.card.id + '"]')
  const avatars = card.locator('[data-assignee]')
  await expect(avatars).toHaveCount(2)
  await page.evaluate(() => document.fonts.ready)
  const bounds = await card.evaluate((el) => {
    const box = (selector: string) => el.querySelector(selector)!.getBoundingClientRect()
    const date = box('time')
    return {
      inset: box('p').left - box('[aria-pressed] svg').left,
      date: date.top + date.height / 2,
      avatars: Array.from(el.querySelectorAll('[data-assignee]'), (a) => {
        const rect = a.getBoundingClientRect()
        return { width: rect.width, center: rect.top + rect.height / 2 }
      }),
    }
  })
  expect(bounds.inset).toBeCloseTo(0)
  for (const avatar of bounds.avatars) {
    expect(avatar.width).toBe(20)
    expect(avatar.center).toBeCloseTo(bounds.date)
  }
  await card.getByRole('button', { name: 'Mark ' + title + ' complete' }).click()
  await expect(card.getByRole('button', { name: 'Mark ' + title + ' incomplete' })).toBeVisible()
})
