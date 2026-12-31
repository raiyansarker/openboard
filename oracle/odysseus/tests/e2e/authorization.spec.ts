import type { APIRequestContext } from '@playwright/test'
import {
  apiGet,
  apiPatch,
  apiPost,
  expect,
  memberId,
  required,
  state,
  teamId,
  test,
} from './fixtures'

test.use({ storageState: state('policyOwner') })

test('only the current team can read or write and denials preserve the snapshot', async ({
  browser,
  url,
  snapshot,
  initial,
}) => {
  for (const [name, status] of [
    ['member', 404],
    ['policyUnassigned', 403],
    [null, 401],
  ] as const) {
    const context = await browser.newContext({
      storageState: name ? state(name) : { cookies: [], origins: [] },
    })
    try {
      expect((await apiGet(context.request, url)).status()).toBe(status)
      const result = await apiPost(context.request, url, {
        data: { type: 'board.rename', title: 'Denied' },
      })
      expect(result.status()).toBe(status)
      expect(await snapshot()).toEqual(initial)
    } finally {
      await context.close()
    }
  }
})

test('role updates use current membership and preserve the last owner', async ({
  browser,
  request,
  url,
  snapshot,
}) => {
  const admin = await browser.newContext({ storageState: state('policyAdmin') })
  const member = await browser.newContext({ storageState: state('policyMember') })
  const organizationId = teamId('policy')
  const update = (actor: APIRequestContext, target: string, role: string) =>
    apiPatch(
      actor,
      `/api/organizations/${organizationId}/members/${memberId('policy' + target, 'policy')}`,
      { data: { role } },
    )
  try {
    for (const actor of [member.request, admin.request]) {
      const response = await apiPost(actor, url, {
        data: { type: 'board.rename', title: 'Team edit' },
      })
      expect(response.status()).toBe(200)
    }
    const before = await snapshot()
    expect((await update(member.request, 'Admin', 'member')).status()).toBe(403)
    expect((await update(admin.request, 'Owner', 'member')).status()).toBe(403)
    expect((await update(admin.request, 'Member', 'owner')).status()).toBe(403)
    const leave = await apiPost(request, `/api/organizations/${organizationId}/leave`)
    expect(leave.status()).toBe(409)
    expect((await update(admin.request, 'Member', 'admin')).ok()).toBe(true)
    expect((await update(request, 'Member', 'member')).ok()).toBe(true)
    const settings = await admin.newPage()
    await settings.goto(`/b/${before.board.id}/settings`)
    const deleteBoard = settings.getByRole('button', { name: 'Delete board' })
    await expect(deleteBoard).toBeVisible()
    expect((await update(request, 'Admin', 'member')).ok()).toBe(true)
    expect((await update(admin.request, 'Member', 'admin')).status()).toBe(403)
    expect((await apiPost(admin.request, url, { data: { type: 'board.delete' } })).status()).toBe(
      403,
    )
    await expect(deleteBoard).toHaveCount(0)
    await expect(settings.getByRole('textbox', { name: 'Board name' })).toHaveValue(
      before.board.title,
    )
    expect(await snapshot()).toEqual(before)
  } finally {
    await update(request, 'Admin', 'admin')
    await update(request, 'Member', 'member')
    await admin.close()
    await member.close()
  }
})

test('members can delete cards but only managers can delete lists and boards', async ({
  browser,
  url,
  initial,
  change,
  snapshot,
}) => {
  const admin = await browser.newContext({ storageState: state('policyAdmin') })
  const member = await browser.newContext({ storageState: state('policyMember') })
  try {
    const list = required(initial.lists[0])
    const result = await change({ type: 'card.create', listId: list.id, title: 'Team card' })
    if (result.change.kind !== 'card.put') throw new Error('Expected a card')
    const before = await snapshot()
    const removeList = { type: 'list.delete', id: list.id }
    const removeBoard = { type: 'board.delete' }
    for (const data of [removeList, removeBoard]) {
      expect((await apiPost(member.request, url, { data })).status()).toBe(403)
      expect(await snapshot()).toEqual(before)
    }
    const page = await member.newPage()
    await page.goto(`/b/${initial.board.id}`)
    await page.getByRole('button', { name: `List actions for ${list.title}` }).click()
    await expect(page.getByText('Edit list', { exact: true })).toBeVisible()
    await expect(page.getByText('Delete list', { exact: true })).toHaveCount(0)
    await page.keyboard.press('Escape')
    await page.getByRole('button', { name: 'Team card', exact: true }).click()
    await expect(page.getByRole('button', { name: 'Delete card' })).toBeVisible()
    await page.goto(`/b/${initial.board.id}/settings`)
    await expect(page.getByRole('textbox', { name: 'Board name' })).toHaveValue(initial.board.title)
    await expect(page.getByRole('button', { name: 'Delete board' })).toHaveCount(0)
    expect(
      (
        await apiPost(member.request, url, {
          data: { type: 'card.delete', id: result.change.card.id },
        })
      ).status(),
    ).toBe(200)
    expect((await apiPost(admin.request, url, { data: removeList })).status()).toBe(200)
    expect((await apiPost(admin.request, url, { data: removeBoard })).status()).toBe(200)
  } finally {
    await admin.close()
    await member.close()
  }
})

test('only the posting membership can delete a comment, even with identical signatures', async ({
  browser,
  request,
  url,
  initial,
  change,
  snapshot,
  page,
}) => {
  const admin = await browser.newContext({ storageState: state('policyAdmin') })
  const member = await browser.newContext({ storageState: state('policyMember') })
  try {
    const result = await change({
      type: 'card.create',
      listId: required(initial.lists[0]).id,
      title: 'Discuss here',
    })
    if (result.change.kind !== 'card.put') throw new Error('Expected a card')
    const cardId = result.change.card.id
    const comments = async () =>
      (await (await apiGet(request, `${url}/cards/${cardId}/comments`)).json()).items
    const post = async (actor: APIRequestContext, text: string, parentId?: string) => {
      const response = await apiPost(actor, url, {
        data: {
          type: 'comment.create',
          cardId,
          parentId,
          body: {
            type: 'doc',
            content: [{ type: 'paragraph', content: [{ type: 'text', text }] }],
          },
        },
      })
      expect(response.status()).toBe(200)
      return (await comments())[0].id as string
    }
    const root = await post(member.request, 'Member comment')
    const reply = await post(request, 'Owner reply', root)
    const other = await post(admin.request, 'Admin reply', root)
    const remove = async (actor: APIRequestContext, id: string) =>
      (await apiPost(actor, url, { data: { type: 'comment.delete', cardId, id } })).status()
    const before = await snapshot()
    const discussion = await comments()
    for (const [actor, id] of [
      [request, root],
      [admin.request, root],
      [member.request, reply],
      [request, other],
      [admin.request, reply],
      [member.request, other],
    ] as const) {
      expect(await remove(actor, id)).toBe(403)
    }
    expect(await snapshot()).toEqual(before)
    expect(await comments()).toEqual(discussion)
    await page.goto(`/b/${initial.board.id}?card=${cardId}`)
    await expect(page.getByText('Member comment', { exact: true })).toBeVisible()
    await expect(page.getByRole('button', { name: 'Delete comment' })).toHaveCount(1)
    expect(await remove(member.request, root)).toBe(200)
    expect(await comments()).toMatchObject([
      { id: other, parentId: null },
      { id: reply, parentId: null },
    ])
    await expect(page.getByText('Member comment', { exact: true })).toHaveCount(0)
    await expect(page.getByText('Owner reply', { exact: true })).toBeVisible()
    expect(await remove(admin.request, other)).toBe(200)
    expect(await remove(request, reply)).toBe(200)
    expect((await snapshot()).cards[0]).toMatchObject({ commentCount: 0, version: 1 })
  } finally {
    await admin.close()
    await member.close()
  }
})

test('the owner count includes people beyond the first hundred in the roster', async ({ page }) => {
  await page.route(`**/api/organizations/${teamId('policy')}/members`, async (route) => {
    const response = await route.fetch()
    const members = await response.json()
    const owner = members.find((entry: { role: string }) => entry.role === 'owner')
    const others = Array.from({ length: 100 }, (_, index) => ({
      ...owner,
      id: 'person-' + index,
      role: 'member',
      email: `person-${index}@example.com`,
    }))
    await route.fulfill({
      json: [owner, ...others, { ...owner, id: 'another-owner', email: 'second@example.com' }],
    })
  })
  await page.goto(`/organizations/${teamId('policy')}/settings?section=Members`)
  await expect(page.getByText('second@example.com')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Leave', exact: true })).toBeVisible()
})
