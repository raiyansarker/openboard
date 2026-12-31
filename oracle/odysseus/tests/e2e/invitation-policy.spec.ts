import { readFileSync } from 'node:fs'
import type { APIRequestContext } from '@playwright/test'
import {
  apiDelete,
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

test.use({ storageState: state('sharingowner') })

test('an unverified manager cannot send either kind of invitation', async ({
  browser,
  baseURL,
  url,
}) => {
  const actor = await browser.newContext({ storageState: state('unverifiedadmin') })
  try {
    const email = 'sample@example.com'
    expect((await apiGet(actor.request, url + '/guests')).status()).toBe(200)
    expect(
      (
        await apiPost(actor.request, url + '/guests', {
          data: { type: 'invite', email, role: 'viewer' },
        })
      ).status(),
    ).toBe(403)
    const team = await apiPost(
      actor.request,
      `/api/organizations/${teamId('sharing')}/invitations`,
      {
        headers: { origin: new URL(required(baseURL)).origin },
        data: { email, role: 'member' },
      },
    )
    expect(team.status()).toBe(403)
  } finally {
    await actor.close()
  }
})

test('an expired guest key stays invalid after a fresh offer for the same email', async ({
  request,
  browser,
}) => {
  const { board, key } = JSON.parse(readFileSync(state('expired-guest'), 'utf8'))
  const url = '/api/boards/' + board + '/guests'
  const guest = await browser.newContext({ storageState: state('late') })
  try {
    expect((await apiGet(guest.request, '/api/shared/' + key)).status()).toBe(404)
    expect(
      (
        await apiPost(guest.request, '/api/shared/' + key, {
          data: { type: 'accept', role: 'editor' },
        })
      ).status(),
    ).toBe(404)
    expect((await (await apiGet(request, url)).json()).guests).toEqual([])
    const offer = await apiPost(request, url, {
      data: { type: 'invite', email: 'late@example.com', role: 'viewer' },
    })
    expect(offer.status(), await offer.text()).toBe(201)
    const { id } = await offer.json()
    expect(id).not.toBe(key)
    expect((await apiGet(guest.request, '/api/shared/' + key)).status()).toBe(404)
    expect((await apiPost(request, url, { data: { type: 'role', id, role: 'editor' } })).ok()).toBe(
      true,
    )
    const respond = (role: string) =>
      apiPost(guest.request, '/api/shared/' + id, { data: { type: 'accept', role } })
    expect((await respond('viewer')).status()).toBe(404)
    expect((await respond('editor')).status()).toBe(200)
  } finally {
    await guest.close()
  }
})

test('organization invitations enforce the role policy on initial offers and resends', async ({
  request,
  baseURL,
  browser,
}) => {
  const origin = new URL(required(baseURL)).origin
  const headers = { origin }
  const invite = (actor: APIRequestContext, role: unknown, resend = false) =>
    apiPost(actor, `/api/organizations/${teamId('sharing')}/invitations`, {
      headers,
      data: { email: 'unverified@example.com', role, resend },
    })
  for (const role of ['owner', 'member,owner', 'unknown']) {
    expect((await invite(request, role)).status()).toBe(403)
  }
  const malformed = await invite(request, ['member', 'admin'])
  expect(malformed.status()).toBe(422)
  expect((await malformed.json()).errors.role).toHaveLength(1)
  const update = await apiPatch(
    request,
    `/api/organizations/${teamId('sharing')}/members/${memberId('sharingowner', 'sharing')}`,
    { headers, data: { role: 'admin' } },
  )
  expect(update.status()).toBe(403)
  const remove = await apiDelete(
    request,
    `/api/organizations/${teamId('sharing')}/members/${memberId('sharingowner', 'sharing')}`,
    { headers },
  )
  expect(remove.status()).toBe(403)
  const offer = await invite(request, 'member')
  expect(offer.status(), await offer.text()).toBe(200)
  const { id } = await offer.json()
  expect((await invite(request, 'owner', true)).status()).toBe(403)
  expect(await (await invite(request, 'member', true)).json()).toMatchObject({ id, role: 'member' })
  const recipient = await browser.newContext({ storageState: state('unverified') })
  try {
    const blocked = await apiPost(recipient.request, `/api/invitations/${id}/accept`, { headers })
    expect(blocked.status()).toBe(403)
  } finally {
    await recipient.close()
    await apiDelete(request, `/api/organizations/${teamId('sharing')}/invitations/${id}`, {
      headers,
    })
  }
})

test('demotion invalidates outstanding team and guest invitations', async ({
  request,
  baseURL,
  browser,
  url,
}) => {
  const admin = await browser.newContext({ storageState: state('sharingadmin') })
  const guest = await browser.newContext({ storageState: state('pending') })
  const headers = { origin: new URL(required(baseURL)).origin }
  const update = (role: string) =>
    apiPatch(
      request,
      `/api/organizations/${teamId('sharing')}/members/${memberId('sharingadmin', 'sharing')}`,
      { headers, data: { role } },
    )
  try {
    const teamOffer = await apiPost(
      admin.request,
      `/api/organizations/${teamId('sharing')}/invitations`,
      {
        headers,
        data: { email: 'pending@example.com', role: 'member' },
      },
    )
    expect(teamOffer.status()).toBe(200)
    const { id: invitationId } = await teamOffer.json()
    const offer = await apiPost(admin.request, url + '/guests', {
      data: { type: 'invite', email: 'pending@example.com', role: 'viewer' },
    })
    expect(offer.status(), await offer.text()).toBe(201)
    const path = '/api/shared/' + (await offer.json()).id
    expect((await apiGet(guest.request, path)).ok()).toBe(true)
    expect((await update('member')).status()).toBe(204)
    expect((await apiGet(admin.request, url + '/guests')).status()).toBe(403)
    expect(
      (await apiGet(admin.request, `/api/organizations/${teamId('sharing')}/invitations`)).status(),
    ).toBe(403)
    expect((await apiGet(guest.request, path)).status()).toBe(404)
    const stale = await apiPost(guest.request, `/api/invitations/${invitationId}/accept`, {
      headers,
    })
    expect(stale.status()).toBe(404)
    expect((await apiGet(guest.request, url)).status()).toBe(403)
  } finally {
    await update('admin')
    await admin.close()
    await guest.close()
  }
})

test('joining a team replaces a guest grant and leaving cannot revive it', async ({
  request,
  baseURL,
  browser,
  url,
}) => {
  const guest = await browser.newContext({ storageState: state('joiner') })
  const headers = { origin: new URL(required(baseURL)).origin }
  try {
    const offer = await apiPost(request, url + '/guests', {
      data: { type: 'invite', email: 'joiner@example.com', role: 'editor' },
    })
    expect(offer.status()).toBe(201)
    const path = '/api/shared/' + (await offer.json()).id
    expect(
      (await apiPost(guest.request, path, { data: { type: 'accept', role: 'editor' } })).ok(),
    ).toBe(true)
    const teamOffer = await apiPost(
      request,
      `/api/organizations/${teamId('sharing')}/invitations`,
      {
        headers,
        data: { email: 'joiner@example.com', role: 'member' },
      },
    )
    expect(teamOffer.status(), await teamOffer.text()).toBe(200)
    const { id: invitationId } = await teamOffer.json()
    const join = await apiPost(guest.request, `/api/invitations/${invitationId}/accept`, {
      headers,
    })
    expect(join.ok(), await join.text()).toBe(true)
    expect((await apiGet(guest.request, url)).status()).toBe(200)
    expect((await apiGet(guest.request, path)).status()).toBe(404)
    const leave = await apiPost(guest.request, `/api/organizations/${teamId('sharing')}/leave`, {
      headers,
    })
    expect(leave.ok()).toBe(true)
    expect((await apiGet(guest.request, path)).status()).toBe(404)
    expect((await apiGet(guest.request, url)).status()).toBe(403)
  } finally {
    await guest.close()
  }
})
