import { readFileSync } from 'node:fs'
import type { APIRequestContext } from '@playwright/test'
import { expect, required, test } from './fixtures'

const state = (key: string) => `.wrangler/test-state/${key}.json`
test.use({ storageState: state('sharingowner') })

test('an unverified manager cannot send either kind of invitation', async ({
  browser,
  baseURL,
  url,
}) => {
  const actor = await browser.newContext({ storageState: state('unverifiedadmin') })
  try {
    const email = 'sample@example.com'
    expect((await actor.request.get(url + '/guests')).status()).toBe(200)
    expect(
      (
        await actor.request.post(url + '/guests', {
          data: { type: 'invite', email, role: 'viewer' },
        })
      ).status(),
    ).toBe(403)
    const team = await actor.request.post('/api/auth/organization/invite-member', {
      headers: { origin: new URL(required(baseURL)).origin },
      data: { organizationId: 'sharing', email, role: 'member' },
    })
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
    expect((await guest.request.get('/shared/' + key)).status()).toBe(404)
    expect(
      (
        await guest.request.post('/shared/' + key, { data: { type: 'accept', role: 'editor' } })
      ).status(),
    ).toBe(404)
    expect((await (await request.get(url)).json()).guests).toEqual([])
    const offer = await request.post(url, {
      data: { type: 'invite', email: 'late@example.com', role: 'viewer' },
    })
    expect(offer.status(), await offer.text()).toBe(201)
    const { id } = await offer.json()
    expect(id).not.toBe(key)
    expect((await guest.request.get('/shared/' + key)).status()).toBe(404)
    expect((await request.post(url, { data: { type: 'role', id, role: 'editor' } })).ok()).toBe(
      true,
    )
    const respond = (role: string) =>
      guest.request.post('/shared/' + id, { data: { type: 'accept', role } })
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
    actor.post('/api/auth/organization/invite-member', {
      headers,
      data: { organizationId: 'sharing', email: 'unverified@example.com', role, resend },
    })
  for (const role of ['owner', 'member,owner', ['member', 'admin'], 'unknown']) {
    expect((await invite(request, role)).status()).toBe(403)
  }
  const update = await request.post('/api/auth/organization/update-member-role', {
    headers,
    data: { organizationId: 'sharing', memberId: 'sharing-sharingowner', role: 'admin' },
  })
  expect(update.status()).toBe(403)
  const remove = await request.post('/api/auth/organization/remove-member', {
    headers,
    data: { organizationId: 'sharing', memberIdOrEmail: 'sharingowner@example.com' },
  })
  expect(remove.status()).toBe(403)
  const offer = await invite(request, 'member')
  expect(offer.status(), await offer.text()).toBe(200)
  const { id } = await offer.json()
  expect((await invite(request, 'owner', true)).status()).toBe(403)
  expect(await (await invite(request, 'member', true)).json()).toMatchObject({ id, role: 'member' })
  const recipient = await browser.newContext({ storageState: state('unverified') })
  try {
    const blocked = await recipient.request.post('/api/auth/organization/accept-invitation', {
      headers,
      data: { invitationId: id },
    })
    expect(blocked.status()).toBe(403)
  } finally {
    await recipient.close()
    await request.post('/api/auth/organization/cancel-invitation', {
      headers,
      data: { invitationId: id },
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
    request.post('/api/auth/organization/update-member-role', {
      headers,
      data: { organizationId: 'sharing', memberId: 'sharing-sharingadmin', role },
    })
  try {
    const teamOffer = await admin.request.post('/api/auth/organization/invite-member', {
      headers,
      data: { organizationId: 'sharing', email: 'pending@example.com', role: 'member' },
    })
    expect(teamOffer.status()).toBe(200)
    const { id: invitationId } = await teamOffer.json()
    const offer = await admin.request.post(url + '/guests', {
      data: { type: 'invite', email: 'pending@example.com', role: 'viewer' },
    })
    expect(offer.status(), await offer.text()).toBe(201)
    const path = '/shared/' + (await offer.json()).id
    expect((await guest.request.get(path)).ok()).toBe(true)
    expect((await update('member')).status()).toBe(200)
    expect((await admin.request.get(url + '/guests')).status()).toBe(403)
    expect(
      (
        await admin.request.get('/api/auth/organization/list-invitations?organizationId=sharing')
      ).status(),
    ).toBe(403)
    expect((await guest.request.get(path)).status()).toBe(404)
    const stale = await guest.request.post('/api/auth/organization/accept-invitation', {
      headers,
      data: { invitationId },
    })
    expect(stale.status()).toBe(400)
    expect((await guest.request.get(url)).status()).toBe(403)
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
    const offer = await request.post(url + '/guests', {
      data: { type: 'invite', email: 'joiner@example.com', role: 'editor' },
    })
    expect(offer.status()).toBe(201)
    const path = '/shared/' + (await offer.json()).id
    expect(
      (await guest.request.post(path, { data: { type: 'accept', role: 'editor' } })).ok(),
    ).toBe(true)
    const teamOffer = await request.post('/api/auth/organization/invite-member', {
      headers,
      data: { organizationId: 'sharing', email: 'joiner@example.com', role: 'member' },
    })
    expect(teamOffer.status(), await teamOffer.text()).toBe(200)
    const { id: invitationId } = await teamOffer.json()
    const join = await guest.request.post('/api/auth/organization/accept-invitation', {
      headers,
      data: { invitationId },
    })
    expect(join.status(), await join.text()).toBe(200)
    expect((await guest.request.get(url)).status()).toBe(200)
    expect((await guest.request.get(path)).status()).toBe(404)
    const leave = await guest.request.post('/api/auth/organization/leave', {
      headers,
      data: { organizationId: 'sharing' },
    })
    expect(leave.ok()).toBe(true)
    expect((await guest.request.get(path)).status()).toBe(404)
    expect((await guest.request.get(url)).status()).toBe(403)
  } finally {
    await guest.close()
  }
})
