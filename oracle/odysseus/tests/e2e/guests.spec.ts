import type { APIRequestContext } from '@playwright/test'
import { newId } from '../../src/client/id'
import {
  apiGet,
  apiPost,
  create,
  expect,
  memberId,
  required,
  state,
  teamId,
  test,
} from './fixtures'

async function invite(request: APIRequestContext, url: string, email: string, role = 'viewer') {
  const result = await apiPost(request, url + '/guests', {
    data: { type: 'invite', email, role },
  })
  expect(result.status(), await result.text()).toBe(201)
  const { id, mail } = await result.json()
  expect(mail).toBe('disabled')
  expect(id).toMatch(/^[0-9a-hjkmnp-tv-z]{26}$/)
  return id as string
}

test('only the verified recipient can review and accept a private board invitation', async ({
  browser,
  request,
  url,
  initial,
  change,
}) => {
  const visitor = await browser.newContext({
    storageState: state('visitor'),
    viewport: { width: 375, height: 740 },
  })
  const signedOut = await browser.newContext({ storageState: { cookies: [], origins: [] } })
  const unverified = await browser.newContext({ storageState: state('unverified') })
  try {
    const card = await change({
      type: 'card.create',
      title: 'Private proof',
      listId: required(initial.lists[0]).id,
      assigneeId: memberId('member'),
    })
    if (card.change.kind !== 'card.put') throw new Error('Expected a card')
    await change({
      type: 'comment.create',
      cardId: card.change.card.id,
      body: {
        type: 'doc',
        content: [
          { type: 'paragraph', content: [{ type: 'text', text: 'Read this after accepting' }] },
        ],
      },
    })
    // A photo's id is the field name in the upload, and ids are ULIDs.
    const imageId = newId()
    const png = {
      name: 'pixel.png',
      mimeType: 'image/png',
      buffer: Buffer.from(
        'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
        'base64',
      ),
    }
    expect(
      (
        await apiPost(request, url, {
          multipart: {
            command: JSON.stringify({ type: 'board.cover' }),
            'photos[]': { ...png, name: imageId },
          },
        })
      ).status(),
    ).toBe(200)
    const id = await invite(request, url, ' Visitor@Example.com ')
    const path = '/shared/' + id
    // The page route and the API differ by the prefix: the dev server serves
    // only the app, and every API call names its origin and its path.
    const apiPath = '/api/shared/' + id
    const media = '/api/shared/' + id + '/media/cover'
    const accept = { type: 'accept', role: 'viewer' }
    const anon = await signedOut.newPage()
    await anon.goto(path)
    // The redirect runs after the shell hydrates, so wait for it rather than
    // reading the address the navigation landed on.
    await expect(anon).toHaveURL(
      (url) => url.pathname === '/login' && url.searchParams.get('next') === path,
    )
    await expect(anon.getByText('Sign in with the email address on your invitation.')).toBeVisible()
    expect((await apiPost(signedOut.request, apiPath, { data: accept })).status()).toBe(401)
    expect((await apiGet(request, apiPath)).status()).toBe(404)
    expect((await apiPost(request, apiPath, { data: accept })).status()).toBe(404)
    const unverifiedId = await invite(request, url, 'unverified@example.com')
    const unverifiedApi = '/api/shared/' + unverifiedId
    expect((await apiGet(unverified.request, unverifiedApi)).status()).toBe(404)
    expect((await apiPost(unverified.request, unverifiedApi, { data: accept })).status()).toBe(403)
    expect((await apiGet(visitor.request, media)).status()).toBe(404)
    expect(
      (await apiPost(visitor.request, apiPath, { data: { ...accept, role: 'editor' } })).status(),
    ).toBe(404)
    const page = await visitor.newPage()
    await page.goto('/onboarding')
    await page.getByRole('link', { name: 'Review' }).click()
    await expect(page).toHaveURL(path)
    await expect(page.getByRole('heading', { name: initial.board.title })).toBeVisible()
    await expect(page.getByText('Private proof')).toHaveCount(0)
    await page.getByRole('button', { name: 'Accept invitation' }).click()
    await expect(page.getByText('View only')).toBeVisible()
    await expect(page.getByRole('button', { name: 'Add list' })).toHaveCount(0)
    const response = await page.reload()
    expect(response?.headers()['cache-control']).toContain('no-store')
    const html = await response?.text()
    for (const field of ['member@example.com', 'assigneeId', initial.board.id, 'organizationName'])
      expect(html).not.toContain(field)
    await page.getByRole('button', { name: 'Private proof' }).click()
    await expect(page.getByText('Read this after accepting')).toBeVisible()
    await page.keyboard.press('Escape')
    for (const resource of [url, url + '/live', url + '/guests', '/api/boards'])
      expect((await apiGet(visitor.request, resource)).status()).toBe(403)
    expect((await apiPost(visitor.request, apiPath, { data: accept })).status()).toBe(404)
    expect(
      (
        await apiPost(visitor.request, apiPath, {
          data: {
            type: 'edit',
            command: {
              type: 'card.create',
              title: 'Denied',
              listId: required(initial.lists[0]).id,
            },
          },
        })
      ).status(),
    ).toBe(403)
    expect((await apiGet(visitor.request, '/api/public/' + id)).status()).toBe(404)
    expect((await apiGet(signedOut.request, media)).status()).toBe(404)
    expect((await apiGet(request, media)).status()).toBe(404)
    const picture = await apiGet(visitor.request, media)
    expect(picture.headers()['cache-control']).toContain('no-store')
    expect(await picture.body()).toEqual(png.buffer)
    await page.goto('/onboarding')
    await page.getByRole('link', { name: 'Open board' }).click()
    await expect(page.getByRole('button', { name: 'Private proof' })).toBeVisible()
    expect((await apiPost(request, url + '/guests', { data: { type: 'revoke', id } })).ok()).toBe(
      true,
    )
    await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
    await expect(page.getByText('Board unavailable')).toBeVisible()
    expect((await apiGet(visitor.request, media)).status()).toBe(404)
    expect((await apiGet(visitor.request, path)).status()).toBe(404)
  } finally {
    await visitor.close()
    await signedOut.close()
    await unverified.close()
  }
})

test('guest edits are scoped to the accepted board and current role', async ({
  browser,
  request,
  url,
  initial,
  snapshot,
}) => {
  const guest = await browser.newContext({ storageState: state('contributor') })
  const other = await create(request, 'Other board')
  const otherUrl = '/api/boards/' + other.board.id
  try {
    const id = await invite(request, url, 'contributor@example.com', 'editor')
    const path = '/shared/' + id
    const apiPath = '/api/shared/' + id
    const edit = (command: object) =>
      apiPost(guest.request, apiPath, { data: { type: 'edit', command } })
    const list = required(initial.lists[0])
    const createCard = { type: 'card.create', title: 'New idea', listId: list.id }
    expect((await edit(createCard)).status()).toBe(404)
    expect(
      (await apiPost(request, otherUrl + '/guests', { data: { type: 'revoke', id } })).status(),
    ).toBe(404)
    expect(
      (await apiPost(guest.request, apiPath, { data: { type: 'accept', role: 'editor' } })).ok(),
    ).toBe(true)
    const page = await guest.newPage()
    await page.goto(path)
    await expect(page.locator('main > header > img')).toHaveAttribute('src', /^\/covers\/.+\.svg$/)
    await page.getByRole('button', { name: 'Add card to ' + list.title }).click()
    await page.getByLabel('Card title').fill('Guest draft')
    await page.getByRole('button', { name: 'Save' }).click()
    await page.getByRole('button', { name: 'Guest draft' }).click()
    await page.getByRole('button', { name: 'Edit card' }).click()
    await page.getByLabel('Card title').fill('Guest revision')
    await page.getByLabel('Completed').check()
    await page.getByRole('button', { name: 'Save' }).click()
    await expect(page.getByRole('dialog')).toContainText('Guest revision')
    await page.keyboard.press('Escape')
    const before = await snapshot()
    const card = required(before.cards[0])
    expect(card).toMatchObject({ title: 'Guest revision', completed: true })
    for (const command of [
      { type: 'board.publish', enabled: true },
      { type: 'board.delete' },
      { type: 'list.delete', id: list.id },
      { type: 'card.delete', id: card.id },
      { ...createCard, assigneeId: memberId('member') },
      {
        type: 'card.update',
        id: card.id,
        version: card.version,
        fields: { title: 'Denied', assigneeId: null },
      },
    ])
      expect((await edit(command)).status()).toBe(403)
    expect((await edit({ ...createCard, listId: required(other.lists[0]).id })).status()).toBe(404)
    expect(await snapshot()).toEqual(before)
    expect(await (await edit(createCard)).json()).toEqual({ ok: true })
    expect(
      (
        await apiPost(request, url + '/guests', { data: { type: 'role', id, role: 'viewer' } })
      ).ok(),
    ).toBe(true)
    expect((await edit(createCard)).status()).toBe(403)
    await page.reload()
    await expect(page.getByText('View only')).toBeVisible()
    await expect(page.getByRole('button', { name: 'Add list' })).toHaveCount(0)
    expect((await apiPost(request, url + '/guests', { data: { type: 'revoke', id } })).ok()).toBe(
      true,
    )
    expect((await edit(createCard)).status()).toBe(404)
  } finally {
    await guest.close()
    await apiPost(request, otherUrl, { data: { type: 'board.delete' } })
  }
})

test('a guest keeps their own team and gets independent roles on two outside boards', async ({
  browser,
  baseURL,
  request,
  initial,
  url,
  snapshot,
}) => {
  const guest = await browser.newContext({ storageState: state('outside') })
  const other = await create(request, 'Shared project')
  const otherUrl = '/api/boards/' + other.board.id
  const headers = { origin: new URL(required(baseURL)).origin }
  const teams = async () => {
    const response = await apiGet(guest.request, '/api/organizations')
    expect(response.ok()).toBe(true)
    return (await response.json()).map((team: { slug: string }) => team.slug)
  }
  const edit = (path: string, listId: string) =>
    apiPost(guest.request, path, {
      data: { type: 'edit', command: { type: 'card.create', title: 'Guest note', listId } },
    })
  try {
    const active = await apiPost(
      guest.request,
      `/api/organizations/${teamId('sharing')}/activate`,
      { headers },
    )
    expect(active.ok()).toBe(true)
    expect(await teams()).toEqual(['sharing'])
    const viewer = await invite(request, url, 'outside@example.com', 'viewer')
    const editor = await invite(request, otherUrl, 'outside@example.com', 'editor')
    const viewPath = '/api/shared/' + viewer
    const editPath = '/api/shared/' + editor
    // The inbox links to the page the guest opens, not to the API route that
    // answers it.
    const viewHref = '/shared/' + viewer
    const editHref = '/shared/' + editor
    for (const [path, role] of [
      [viewPath, 'viewer'],
      [editPath, 'editor'],
    ] as const) {
      const accepted = await apiPost(guest.request, path, { data: { type: 'accept', role } })
      expect(accepted.status()).toBe(200)
    }
    expect(await teams()).toEqual(['sharing'])
    const teamsNow = await (await apiGet(guest.request, '/api/organizations')).json()
    expect(teamsNow.filter((team: { active: boolean }) => team.active)).toHaveLength(1)
    expect(teamsNow.find((team: { active: boolean }) => team.active).slug).toBe('sharing')
    for (const resource of [url, otherUrl, url + '/guests', otherUrl + '/guests']) {
      expect((await apiGet(guest.request, resource)).status()).toBe(404)
    }
    const page = await guest.newPage()
    await page.goto('/')
    const inbox = page.getByRole('region', { name: 'Your invitations' })
    await expect(inbox.getByRole('link', { name: 'Open board' })).toHaveCount(2)
    await expect(inbox.locator(`a[href="${viewHref}"]`)).toBeVisible()
    await expect(inbox.locator(`a[href="${editHref}"]`)).toBeVisible()
    const readList = required(initial.lists[0]).id
    const writeList = required(other.lists[0]).id
    expect((await edit(viewPath, readList)).status()).toBe(403)
    expect((await edit(editPath, readList)).status()).toBe(404)
    expect((await edit(editPath, writeList)).status()).toBe(200)
    expect(await snapshot()).toEqual(initial)
    const revoke = await apiPost(request, otherUrl + '/guests', {
      data: { type: 'revoke', id: editor },
    })
    expect(revoke.ok()).toBe(true)
    expect((await edit(editPath, writeList)).status()).toBe(404)
    expect((await apiGet(guest.request, viewPath)).ok()).toBe(true)
    await page.reload()
    await expect(inbox.getByRole('link', { name: 'Open board' })).toHaveCount(1)
    await expect(inbox.locator(`a[href="${viewHref}"]`)).toBeVisible()
  } finally {
    await guest.close()
    await apiPost(request, otherUrl, { data: { type: 'board.delete' } })
  }
})

test('guest validation, team scope, duplicate addresses and decline', async ({
  browser,
  request,
  url,
}) => {
  const guest = await browser.newContext({ storageState: state('boardonly') })
  const outsider = await browser.newContext({ storageState: state('policyOwner') })
  try {
    const guests = url + '/guests'
    const valid = { type: 'invite', email: 'boardonly@example.com', role: 'viewer' }
    expect((await apiGet(outsider.request, guests)).status()).toBe(404)
    expect((await apiPost(outsider.request, guests, { data: valid })).status()).toBe(404)
    expect(
      (
        await apiPost(request, guests, { data: valid, headers: { origin: 'https://example.org' } })
      ).status(),
    ).toBe(403)
    for (const input of [
      { role: 'admin' },
      { email: 'nope' },
      { userId: 'member' },
      { type: 'accept' },
    ])
      expect((await apiPost(request, guests, { data: { ...valid, ...input } })).status()).toBe(400)
    expect(
      (await apiPost(request, guests, { data: { ...valid, email: 'PEER@example.com' } })).status(),
    ).toBe(409)
    const id = await invite(request, url, valid.email)
    expect(
      (
        await apiPost(request, guests, { data: { ...valid, email: 'BOARDONLY@EXAMPLE.COM' } })
      ).status(),
    ).toBe(409)
    expect((await apiPost(request, guests, { data: { type: 'resend', id } })).status()).toBe(503)
    const path = '/shared/' + id
    const apiPath = '/api/shared/' + id
    expect(
      (
        await apiPost(guest.request, apiPath, {
          data: { type: 'decline' },
          headers: { origin: 'https://example.org' },
        })
      ).status(),
    ).toBe(403)
    const page = await guest.newPage()
    await page.goto(path)
    await page.getByRole('button', { name: 'Decline' }).click()
    await expect(page).toHaveURL('/onboarding')
    expect((await apiGet(guest.request, apiPath)).status()).toBe(404)
    expect(await (await apiGet(request, guests)).json()).toEqual({ guests: [], mailEnabled: false })
  } finally {
    await guest.close()
    await outsider.close()
  }
})
