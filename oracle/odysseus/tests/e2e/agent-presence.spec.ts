import { request, type APIRequestContext, type Page } from '@playwright/test'
import { createHash, randomBytes } from 'node:crypto'
import {
  apiPost,
  apiURL,
  create,
  expect,
  memberId,
  required,
  state,
  teamId,
  test,
} from './fixtures'

async function connect(
  agent: APIRequestContext,
  approval: Page,
  board: { id: string; title: string },
  write: boolean,
  clientName: string,
  comment = false,
  assign = false,
  additionalBoard?: { title: string },
) {
  // Follow the same discovery path as a desktop client. The consent form
  // decides which of the advertised permissions the member actually grants.
  const challenge = await agent.post('/mcp', {
    data: { jsonrpc: '2.0', id: 0, method: 'initialize' },
  })
  expect(challenge.status()).toBe(401)
  expect(await challenge.text()).toBe('')
  const metadataURL = apiURL + '/.well-known/oauth-protected-resource/mcp'
  expect(challenge.headers()['www-authenticate']).toBe(`Bearer resource_metadata="${metadataURL}"`)
  const metadata = await (await agent.get(metadataURL)).json()
  expect(metadata.resource).toBe(apiURL + '/mcp')
  const redirect = 'http://127.0.0.1:12345/callback'
  const registration = await agent.post('/oauth/register', {
    data: {
      client_name: clientName,
      redirect_uris: [redirect],
      token_endpoint_auth_method: 'none',
    },
  })
  expect(registration.status()).toBe(201)
  const { client_id } = await registration.json()
  const verifier = randomBytes(32).toString('base64url')
  const common = { client_id, redirect_uri: redirect, resource: apiURL + '/mcp' }
  const query = new URLSearchParams({
    ...common,
    response_type: 'code',
    state: crypto.randomUUID(),
    scope: metadata.scopes_supported.join(' '),
    code_challenge_method: 'S256',
    code_challenge: createHash('sha256').update(verifier).digest('base64url'),
  })
  await approval.route(redirect + '**', (route) => route.fulfill({ body: 'Connected' }))
  await approval.goto('/agents/authorize?' + query)
  const organizations = approval.getByRole('navigation', { name: 'Organizations' })
  const organization = organizations.locator(`a[href="#boards/${teamId('one')}"]`)
  await organization.click()
  await expect(organizations).toHaveCount(0)
  const firstBoard = approval.getByRole('option', { name: board.title, exact: true })
  if (additionalBoard) {
    await expect(approval).toHaveURL(/#boards\//)
    await approval.goBack()
    await expect(approval.getByRole('heading', { name: 'Choose an organization' })).toBeVisible()
    await approval.goForward()
    await approval.getByRole('button', { name: 'Select all', exact: true }).click()
    await expect(firstBoard).toHaveAttribute('aria-selected', 'true')
    const other = approval.getByRole('option', { name: additionalBoard.title, exact: true })
    await expect(other).toHaveAttribute('aria-selected', 'true')
    await approval.getByRole('button', { name: 'Deselect all' }).click()
    await expect(approval.getByRole('button', { name: 'Allow read access' })).toBeDisabled()
    const search = approval.getByRole('combobox', { name: 'Search boards' })
    await search.fill('Missing ' + crypto.randomUUID())
    await expect(approval.getByRole('status')).toContainText('No matching boards.')
    await search.fill(additionalBoard.title)
    await other.click()
    await search.fill(board.title)
  }
  await firstBoard.click()
  const editSwitch = approval.getByRole('switch', { name: /Create, edit/ })
  const commentSwitch = approval.getByRole('switch', { name: /Post comments/ })
  await expect(editSwitch).toHaveAttribute('aria-checked', 'false')
  await expect(commentSwitch).toHaveAttribute('aria-checked', 'false')
  if (write) await editSwitch.click()
  if (comment) await commentSwitch.click()
  if (assign) {
    const box = approval.getByRole('switch', { name: /List member names/ })
    await expect(box).toHaveAttribute('aria-checked', 'false')
    await box.click()
  }
  const label = comment
    ? write
      ? 'Allow edits and comments'
      : 'Allow comments'
    : write
      ? 'Allow edits'
      : 'Allow read access'
  await approval.getByRole('button', { name: label }).click()
  await approval.waitForURL(redirect + '**')
  const callback = new URL(approval.url()).searchParams
  expect(callback.get('state')).toBe(query.get('state'))
  const token = await agent.post('/oauth/token', {
    form: {
      ...common,
      code: callback.get('code') ?? '',
      code_verifier: verifier,
      grant_type: 'authorization_code',
    },
  })
  expect(token.status()).toBe(200)
  const credentials = await token.json()
  expect(credentials.scope).toBe(
    ['board:read', write && 'board:write', comment && 'board:comment', assign && 'board:assign']
      .filter(Boolean)
      .join(' '),
  )

  const headers = {
    Accept: 'application/json, text/event-stream',
    Authorization: 'Bearer ' + credentials.access_token,
  }
  const initialize = async (implementation = clientName) => {
    const init = await agent.post('/mcp', {
      headers,
      data: {
        jsonrpc: '2.0',
        id: 0,
        method: 'initialize',
        params: {
          protocolVersion: '2025-11-25',
          capabilities: {},
          clientInfo: { name: implementation, version: '1' },
        },
      },
    })
    expect(init.status()).toBe(200)
    expect(await init.json()).toMatchObject({ result: { serverInfo: { name: 'OpenBoard' } } })
    const session = init.headers()['mcp-session-id']
    if (!session) throw new Error('No MCP session returned')
    const active = { ...headers, 'Mcp-Session-Id': session }
    expect(
      (
        await agent.post('/mcp', {
          headers: active,
          data: { jsonrpc: '2.0', method: 'notifications/initialized' },
        })
      ).status(),
    ).toBe(202)
    return active
  }
  const first = await initialize()
  const call = (name = 'read_board', args: Record<string, unknown> = {}, connection = first) =>
    agent.post('/mcp', {
      headers: connection,
      data: {
        jsonrpc: '2.0',
        id: 1,
        method: 'tools/call',
        params: { name, arguments: args },
      },
    })

  return { initialize, first, call }
}

for (const write of [false, true]) {
  test(`agent ${write ? 'edits' : 'reads'} appear beside two people and disconnect revokes the token`, async ({
    initial,
    browser,
    page,
  }) => {
    // The agent never has the approving browser's cookies.
    const agent = await request.newContext({ baseURL: apiURL })
    const approval = await page.context().newPage()
    const peer = await browser.newPage({ storageState: state('peer') })
    try {
      const { initialize, call } = await connect(
        agent,
        approval,
        initial.board,
        write,
        'Test assistant',
      )
      await page.goto('/b/' + initial.board.id)
      await peer.goto(page.url())
      const avatars = page.locator('[data-status] [data-avatar]')
      await expect(avatars).toHaveCount(2)
      const response = await call()
      expect(response.status()).toBe(200)
      const message = await response.json()
      expect(message.id).toBe(1)
      expect(JSON.parse(message.result.content[0].text).board.id).toBe(initial.board.id)
      const activity = page.getByRole('status', { name: 'AI activity' })
      await expect(activity).toContainText('Test assistant is viewing this board for you')
      await expect(avatars).toHaveCount(2)
      await expect(page.locator('[data-status] [data-agent-avatar]')).toHaveCount(1)
      const face = page.getByRole('button', { name: 'AI agent Test assistant' })
      await expect(face).toBeVisible()
      await face.hover()
      await expect(page.getByRole('dialog', { name: 'AI agent Test assistant' })).toContainText(
        'is viewing this board for you',
      )
      await page.mouse.move(0, 0)
      const observer = peer.getByRole('status', { name: 'AI activity' })
      await expect(observer).toContainText('Test assistant is viewing this board for ')
      await expect(observer).not.toContainText('for you')

      // Inspector sends a machine name here. Both sessions should still
      // display the OAuth name that the member approved.
      const second = await initialize('test-assistant')
      expect((await call('read_board', {}, second)).status()).toBe(200)
      await expect(observer.getByText('Test assistant', { exact: true })).toHaveCount(2)
      await expect(avatars).toHaveCount(2)
      await expect(face).toHaveCount(1)
      expect((await agent.delete('/mcp', { headers: second })).status()).toBe(204)
      await expect(observer.getByText('Test assistant', { exact: true })).toHaveCount(1)
      expect((await call('read_board', {}, second)).status()).toBe(404)
      const create = await call('create_card', {
        title: 'Agent draft',
        description: 'Check the launch date.',
        listId: initial.lists[0]!.id,
        revision: initial.board.revision,
      })
      const result = (await create.json()).result
      if (write) {
        await expect(observer).toContainText('created “Agent draft”')
        const { card, revision } = JSON.parse(result.content[0].text)
        expect(card).toMatchObject({ description: 'Check the launch date.', version: 1 })
        expect(revision).toBe(initial.board.revision + 1)
        const claim = await call('claim_card', { id: card.id, version: card.version })
        expect((await claim.json()).result.isError).toBeFalsy()
        await expect(activity).toContainText('claimed “Agent draft”')
      } else {
        expect(result.isError).toBe(true)
      }
      await approval.goto('/settings/agents')
      await expect(approval.getByText(/Last used/).first()).toBeVisible()
      if (write)
        await expect(approval.getByText('claimed “Agent draft”', { exact: false })).toBeVisible()
      await approval
        .getByRole('listitem')
        .filter({ has: approval.getByRole('button', { name: 'Disconnect' }) })
        .filter({ hasText: initial.board.title })
        .getByRole('button', { name: 'Disconnect' })
        .click()
      await approval.getByRole('dialog').getByRole('button', { name: 'Disconnect' }).click()
      await expect(approval.getByText('Agent access revoked.')).toBeVisible()
      await expect(activity).toBeHidden()
      await expect(observer).toBeHidden()
      await expect(avatars).toHaveCount(2)
      await expect(page.locator('[data-status] [data-agent-avatar]')).toHaveCount(0)
      expect((await call()).status()).toBe(401)
    } finally {
      await approval.close()
      await peer.close()
      await agent.dispose()
    }
  })
}

test('two members can run agents independently after one browser closes', async ({
  initial,
  page,
  browser,
}) => {
  const peer = await browser.newPage({ storageState: state('peer') })
  const agent = await request.newContext({ baseURL: apiURL })
  const other = await request.newContext({ baseURL: apiURL })
  try {
    const [a, b] = await Promise.all([
      connect(agent, page, initial.board, false, 'Reader'),
      connect(other, peer, initial.board, false, 'Planner'),
    ])
    const board = '/b/' + initial.board.id
    await Promise.all([page.goto(board), peer.goto(board)])
    const avatars = page.locator('[data-status] [data-avatar]')
    await expect(avatars).toHaveCount(2)
    const activity = page.getByRole('status', { name: 'AI activity' })
    const peerActivity = peer.getByRole('status', { name: 'AI activity' })
    const reads = await Promise.all([a.call(), b.call()])
    for (const response of reads) expect(response.status()).toBe(200)
    await expect(activity).toContainText('Reader is viewing this board for you')
    await expect(peerActivity).toContainText('Planner is viewing this board for you')
    await expect(activity).not.toContainText('Planner is viewing this board for you')
    await expect(page.locator('[data-status] [data-agent-avatar]')).toHaveCount(2)
    await peer.close()
    await expect(avatars).toHaveCount(1)
    expect((await b.call()).status()).toBe(200)
    await expect(activity).toContainText('Planner is viewing this board for ')
    await page.reload()
    await expect(activity.getByText('Planner', { exact: true })).toHaveCount(1)
    await expect(avatars).toHaveCount(1)
    expect((await other.delete('/mcp', { headers: b.first })).status()).toBe(204)
    await expect(activity).not.toContainText('Planner')
    expect((await a.call()).status()).toBe(200)
    await expect(activity).toContainText('Reader is viewing this board for you')
  } finally {
    if (!peer.isClosed()) await peer.close()
    await Promise.all([agent.dispose(), other.dispose()])
  }
})

test('two authorized agents competing for one task produce a single assignment', async ({
  initial,
  page,
  browser,
  snapshot,
}) => {
  const peer = await browser.newPage({ storageState: state('peer') })
  const agent = await request.newContext({ baseURL: apiURL })
  const other = await request.newContext({ baseURL: apiURL })
  try {
    const [a, b] = await Promise.all([
      connect(agent, page, initial.board, true, 'Reader'),
      connect(other, peer, initial.board, true, 'Planner'),
    ])
    const response = await a.call('create_card', {
      title: 'Unclaimed task',
      listId: initial.lists[0]!.id,
      revision: initial.board.revision,
    })
    const { card } = JSON.parse((await response.json()).result.content[0].text)
    const work = async (connection: typeof a) => {
      const result = await connection.call('find_available_work')
      return JSON.parse((await result.json()).result.content[0].text).cards
    }
    for (const client of [a, b])
      expect(await work(client)).toEqual([
        expect.objectContaining({ id: card.id, version: card.version }),
      ])
    const attempts = await Promise.all(
      [a, b].map(async (client) => {
        const result = await client.call('claim_card', { id: card.id, version: card.version })
        return (await result.json()).result
      }),
    )
    expect(attempts.filter((result) => result.isError)).toHaveLength(1)
    const winner = JSON.parse(attempts.find((result) => !result.isError).content[0].text).card
    const final = await snapshot()
    expect(final.board.revision).toBe(initial.board.revision + 2)
    expect(winner.assigneeId).toBeTruthy()
    expect(final.cards).toEqual([
      expect.objectContaining({
        id: card.id,
        assigneeId: winner.assigneeId,
        version: card.version + 1,
      }),
    ])
    expect(await work(b)).toEqual([])
  } finally {
    await peer.close()
    await Promise.all([agent.dispose(), other.dispose()])
  }
})

test('one approval covers selected boards and excludes later boards', async ({ initial, page }) => {
  const agent = await request.newContext({ baseURL: apiURL })
  const second = await create(page.request, 'Planning ' + crypto.randomUUID())
  const cleanup = [second.board.id]
  try {
    const { call } = await connect(
      agent,
      page,
      initial.board,
      false,
      'Planning assistant',
      false,
      false,
      second.board,
    )
    const later = await create(page.request, 'Private ' + crypto.randomUUID())
    cleanup.push(later.board.id)
    for (const board of [initial.board, second.board]) {
      const result = await call('read_board', { boardId: board.id })
      expect(await result.text()).toContain(board.title)
    }
    const refused = await call('read_board', { boardId: later.board.id })
    expect((await refused.json()).result.isError).toBe(true)
  } finally {
    for (const id of cleanup)
      await apiPost(page.request, '/api/boards/' + id, { data: { type: 'board.delete' } })
    await agent.dispose()
  }
})

test('approval excludes other boards that the same member can edit', async ({
  initial,
  page,
  snapshot,
}) => {
  const agent = await request.newContext({ baseURL: apiURL })
  const other = await create(page.request, 'Second board')
  const path = '/api/boards/' + other.board.id
  try {
    const created = await apiPost(page.request, path, {
      data: {
        type: 'card.create',
        listId: required(other.lists[0]).id,
        title: 'Outside the grant',
      },
    })
    expect(created.status()).toBe(200)
    const { change } = await created.json()
    const { call } = await connect(agent, page, initial.board, true, 'Board assistant')
    const search = await call('search_cards', { query: 'Outside the grant' })
    expect(JSON.parse((await search.json()).result.content[0].text).cards).toEqual([])
    const read = await call('read_card', { id: change.card.id })
    expect((await read.json()).result.isError).toBe(true)
    expect(await read.text()).not.toContain('Outside the grant')
    const update = await call('update_card', { id: change.card.id, version: 1, title: 'Attempt' })
    expect((await update.json()).result.isError).toBe(true)
    const otherSnapshot = await page.request.get(apiURL + path)
    expect((await otherSnapshot.json()).cards).toEqual([
      expect.objectContaining({ title: 'Outside the grant', version: 1 }),
    ])
    expect((await snapshot()).board.revision).toBe(initial.board.revision)
  } finally {
    await apiPost(page.request, path, { data: { type: 'board.delete' } })
    await agent.dispose()
  }
})

test('comment-only approval publishes attributed handoffs without editing or notifying', async ({
  initial,
  page,
  browser,
  change,
  snapshot,
}) => {
  const created = await change({
    type: 'card.create',
    listId: required(initial.lists[0]).id,
    title: 'Release notes',
  })
  if (created.change.kind !== 'card.put') throw new Error('Missing card')
  const card = created.change.card
  const approval = await page.context().newPage()
  const peer = await browser.newPage({ storageState: state('peer') })
  const agent = await request.newContext({ baseURL: apiURL })
  try {
    const { call } = await connect(agent, approval, initial.board, false, 'Reviewer', true)
    const board = '/b/' + initial.board.id
    await peer.goto(board)
    const edit = await call('update_card', {
      id: card.id,
      version: card.version,
      title: 'Unexpected',
    })
    expect((await edit.json()).result.isError).toBe(true)
    const comment = await call('post_comment', {
      id: card.id,
      revision: created.board.revision,
      text: 'Review ready',
    })
    const saved = JSON.parse((await comment.json()).result.content[0].text)
    const activity = peer.getByRole('status', { name: 'AI activity' })
    await expect(activity).toContainText('Reviewer commented on “Release notes”')
    const fields = {
      id: card.id,
      revision: saved.revision,
      completed: 'Checked the release notes',
      verification: 'Preview passed',
      risks: 'Pending translation',
      nextOwner: 'Reviewer on duty',
      nextStep: 'Review the copy',
    }
    const handoff = await call('post_handoff', fields)
    expect((await handoff.json()).result.isError).toBeFalsy()
    const retry = await call('post_handoff', fields)
    expect((await retry.json()).result.isError).toBe(true)
    await expect(activity).toContainText('Reviewer posted a handoff for “Release notes”')
    await peer.getByRole('button', { name: 'Open 2 comments on Release notes' }).click()
    const feed = peer.getByRole('region', { name: 'Discussion' })
    await expect(feed.getByTitle('Agent Reviewer')).toHaveCount(2)
    await expect(feed.getByText('Review ready')).toBeVisible()
    await expect(feed.getByText('Next step — Review the copy')).toBeVisible()
    await approval.goto('/settings/agents')
    const row = approval
      .getByRole('listitem')
      .filter({ has: approval.getByRole('button', { name: 'Disconnect' }) })
      .filter({ hasText: initial.board.title })
    await expect(row).toContainText('Read, comment')
    await row.getByRole('button', { name: 'Disconnect' }).click()
    await approval.getByRole('dialog').getByRole('button', { name: 'Disconnect' }).click()
    await expect(approval.getByText('Agent access revoked.')).toBeVisible()
    await peer.reload()
    await expect(feed.getByTitle('Agent Reviewer')).toHaveCount(2)
    expect((await call('post_handoff', fields)).status()).toBe(401)
    expect((await snapshot()).cards).toEqual([
      expect.objectContaining({
        title: card.title,
        version: card.version,
        assigneeId: null,
        commentCount: 2,
      }),
    ])
  } finally {
    await approval.close()
    await peer.close()
    await agent.dispose()
  }
})

test('a linked blocker follows its prerequisite and controls available work', async ({
  initial,
  page,
  change,
}) => {
  const createTask = async (title: string) => {
    const event = await change({
      type: 'card.create',
      listId: required(initial.lists[0]).id,
      title,
    })
    if (event.change.kind !== 'card.put') throw new Error('Missing card')
    return event.change.card
  }
  const task = await createTask('Publish')
  const dependency = await createTask('Review')
  const agent = await request.newContext({ baseURL: apiURL })
  const approval = await page.context().newPage()
  try {
    const { call } = await connect(agent, approval, initial.board, true, 'Planner', true)
    const read = async (name: string) =>
      JSON.parse((await (await call(name)).json()).result.content[0].text)
    const { board } = await read('read_board')
    await page.goto('/b/' + board.id)
    const report = await call('report_blocker', {
      id: task.id,
      blockerId: dependency.id,
      revision: board.revision,
      reason: 'Review required',
      resolver: 'Editor',
    })
    expect((await report.json()).result.isError).toBeFalsy()
    const activity = page.getByRole('status', { name: 'AI activity' })
    await expect(activity).toContainText('Planner reported a blocker on “Publish” for you')
    expect((await read('find_available_work')).cards).toEqual([
      expect.objectContaining({ id: dependency.id }),
    ])
    await expect(activity).toContainText('Planner is checking dependencies on this board for you')
    expect((await read('read_board')).cards).toContainEqual(
      expect.objectContaining({ id: task.id, blockedBy: [dependency.id] }),
    )
    await expect(activity).toContainText('Planner is viewing this board for you')
    await page.getByRole('button', { name: 'Open 1 comment on Publish' }).click()
    const link = page.getByRole('link', { name: /prerequisite · Review/ })
    await expect(link).toHaveAttribute('href', '/b/' + board.id + '?card=' + dependency.id)
    await expect(link).toContainText('Open prerequisite')
    await change({
      type: 'card.update',
      id: dependency.id,
      version: dependency.version,
      fields: { completed: true },
    })
    await expect(link).toContainText('Completed prerequisite')
    expect((await read('find_available_work')).cards).toEqual([
      expect.objectContaining({ id: task.id }),
    ])
  } finally {
    await approval.close()
    await agent.dispose()
  }
})

test('the approving member reviews the exact reassignment before it changes a card', async ({
  page,
  initial,
  change,
  snapshot,
}) => {
  const created = await change({
    type: 'card.create',
    listId: required(initial.lists[0]).id,
    title: 'Review billing',
    assigneeId: memberId('member'),
  })
  if (created.change.kind !== 'card.put') throw new Error('Missing task')
  const card = created.change.card
  const agent = await request.newContext({ baseURL: apiURL })
  try {
    const { call } = await connect(agent, page, initial.board, true, 'Planner', false, true)
    const members = (await (await call('list_assignees')).json()).result.structuredContent.members
    const target = members.find((person: { id: string }) => person.id === memberId('peer'))
    expect(target).toBeDefined()
    expect(target).not.toHaveProperty('email')
    const propose = async () => {
      const response = await call('request_assignment', {
        id: card.id,
        version: card.version,
        assigneeId: target.id,
      })
      const proposal = (await response.json()).result.structuredContent
      expect(proposal.status).toBe('pending')
      await page.goto(proposal.reviewUrl)
      const dialog = page.getByRole('dialog', { name: 'Review assignment' })
      await expect(dialog).toContainText('Review billing')
      await expect(dialog).toContainText(target.name)
      await expect(dialog).toContainText(memberId('member').slice(-8))
      await expect(dialog).toContainText(target.id.slice(-8))
      expect((await snapshot()).cards[0]?.assigneeId).toBe(memberId('member'))
      return dialog
    }
    await page.setViewportSize({ width: 320, height: 640 })
    const first = await propose()
    await first.getByRole('button', { name: 'Decline' }).click()
    await expect(page.getByText('Assignment declined.')).toBeVisible()
    expect((await snapshot()).board.revision).toBe(created.board.revision)
    const stale = await propose()
    const renamed = await change({ type: 'board.rename', title: 'New project name' })
    await stale.getByRole('button', { name: 'Confirm assignment' }).click()
    await expect(page.getByText(/This request is no longer available/)).toBeVisible()
    expect((await snapshot()).cards[0]?.assigneeId).toBe(memberId('member'))
    const second = await propose()
    await second.getByRole('button', { name: 'Confirm assignment' }).click()
    await expect(page.getByText('Assignment saved.')).toBeVisible()
    await expect(page.getByRole('button', { name: 'Review assignment' })).toHaveCount(0)
    await expect(page.getByText(/Planner assigned “Review billing”/)).toBeVisible()
    const saved = await snapshot()
    expect(saved.cards[0]?.assigneeId).toBe(target.id)
    expect(saved.board.revision).toBe(renamed.board.revision + 1)
  } finally {
    await agent.dispose()
  }
})

test('the phone avatar opens both sessions without covering the title or changing the people count', async ({
  browser,
  initial,
  change,
}) => {
  const created = await change({
    type: 'card.create',
    listId: required(initial.lists[0]).id,
    title: 'Ready ' + 'W'.repeat(172),
  })
  if (created.change.kind !== 'card.put') throw new Error('Missing task')
  const card = created.change.card
  const agent = await request.newContext({ baseURL: apiURL })
  const page = await browser.newPage({
    storageState: state('member'),
    viewport: { width: 320, height: 640 },
    hasTouch: true,
    reducedMotion: 'reduce',
  })
  const approval = page
  const peers = await Promise.all(
    ['peer', 'links-presence', 'directory-presence'].map((actor) =>
      browser.newPage({ storageState: state(actor) }),
    ),
  )
  const board = '/b/' + initial.board.id
  const client = 'Assistant ' + 'A'.repeat(54)
  try {
    const { call, initialize } = await connect(agent, approval, initial.board, true, client)
    await Promise.all([page, ...peers].map((person) => person.goto(board)))
    const humans = page.locator('[data-status]')
    await expect(humans).toContainText('4 people online')
    await expect(humans).toContainText('+2')
    const second = await initialize()
    await call('read_board', {}, second)
    await call('read_card', { id: card.id })
    const activity = page.getByRole('status', { name: 'AI activity' })
    await expect(activity).toHaveAttribute('aria-live', 'polite')
    await expect(activity.getByText(client, { exact: true })).toHaveCount(2)
    const avatar = humans.getByRole('button', { name: 'AI agent ' + client })
    await expect(avatar).toBeVisible()
    await expect(humans).toContainText('4 people online')
    await expect(humans).toContainText('+3')
    const avatarBox = required((await avatar.boundingBox()) ?? undefined)
    const title = required((await page.locator('.board-title').boundingBox()) ?? undefined)
    expect(avatarBox.x + avatarBox.width).toBeLessThanOrEqual(title.x)
    await avatar.focus()
    await page.keyboard.press('Enter')
    const details = page.getByRole('dialog', { name: 'AI agent ' + client })
    await expect(details.getByText(client, { exact: true })).toHaveCount(2)
    const open = details.getByRole('button', { name: /Open card/ })
    await expect(open).toContainText(card.title)
    expect(await details.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true)
    await open.focus()
    await page.keyboard.press('Enter')
    await expect(page).toHaveURL(new RegExp('card=' + card.id))
    await page.keyboard.press('Escape')
    await expect(page).toHaveURL(new RegExp(initial.board.id + '$'))
    const edit = await call('update_card', {
      id: card.id,
      version: card.version,
      title: 'Ready for handoff',
    })
    expect((await edit.json()).result.isError).toBeFalsy()
    await avatar.tap()
    await expect(open).toContainText('saved changes to “Ready for handoff”')
    await open.tap()
    await expect(page).toHaveURL(new RegExp('card=' + card.id))
  } finally {
    await agent.dispose()
    await Promise.all([page, ...peers].map((person) => person.context().close()))
  }
})
