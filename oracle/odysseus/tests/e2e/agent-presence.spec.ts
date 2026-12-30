import { request } from '@playwright/test'
import { createHash, randomBytes } from 'node:crypto'
import { apiURL, expect, state, test } from './fixtures'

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
      const redirect = 'http://127.0.0.1:12345/callback'
      const registration = await agent.post('/oauth/register', {
        data: {
          client_name: 'Test assistant',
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
        scope: 'board:read board:write',
        code_challenge_method: 'S256',
        code_challenge: createHash('sha256').update(verifier).digest('base64url'),
      })
      await approval.route(redirect + '**', (route) => route.fulfill({ body: 'Connected' }))
      await approval.goto('/agents/authorize?' + query)
      await approval.getByRole('combobox').selectOption(initial.board.id)
      await expect(approval.getByRole('checkbox')).not.toBeChecked()
      if (write) await approval.getByRole('checkbox').check()
      await approval
        .getByRole('button', { name: write ? 'Allow edits' : 'Allow read access' })
        .click()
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
      expect(credentials.scope).toBe(write ? 'board:read board:write' : 'board:read')

      await page.goto('/b/' + initial.board.id)
      await peer.goto(page.url())
      const avatars = page.locator('[data-status] [data-avatar]')
      await expect(avatars).toHaveCount(2)
      const headers = {
        Accept: 'application/json, text/event-stream',
        Authorization: 'Bearer ' + credentials.access_token,
      }
      const initialize = async () => {
        const init = await agent.post('/mcp', {
          headers,
          data: {
            jsonrpc: '2.0',
            id: 0,
            method: 'initialize',
            params: {
              protocolVersion: '2025-11-25',
              capabilities: {},
              clientInfo: { name: 'Test assistant', version: '1' },
            },
          },
        })
        expect(init.status()).toBe(200)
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
      const response = await call()
      expect(response.status()).toBe(200)
      const message = await response.json()
      expect(message.id).toBe(1)
      expect(JSON.parse(message.result.content[0].text).board.id).toBe(initial.board.id)
      const activity = page.getByRole('status', { name: 'AI activity' })
      await expect(activity).toContainText('Test assistant is viewing this board for you')
      await expect(avatars).toHaveCount(2)
      await expect(page.locator('[data-agent-badge]')).toHaveCount(1)
      const observer = peer.getByRole('status', { name: 'AI activity' })
      await expect(observer).toContainText('Test assistant is viewing this board for ')
      await expect(observer).not.toContainText('for you')

      const second = await initialize()
      expect((await call('read_board', {}, second)).status()).toBe(200)
      await expect(observer.getByText('Test assistant', { exact: true })).toHaveCount(2)
      await expect(avatars).toHaveCount(2)
      expect((await agent.delete('/mcp', { headers: second })).status()).toBe(204)
      await expect(observer.getByText('Test assistant', { exact: true })).toHaveCount(1)
      expect((await call('read_board', {}, second)).status()).toBe(404)
      const create = await call('create_card', {
        title: 'Agent draft',
        listId: initial.lists[0]!.id,
        revision: initial.board.revision,
      })
      const result = (await create.json()).result
      if (write) {
        await expect(observer).toContainText('editing “Agent draft”')
        const { card } = JSON.parse(result.content[0].text)
        const claim = await call('claim_card', { id: card.id, version: card.version })
        expect((await claim.json()).result.isError).toBeFalsy()
        await expect(activity).toContainText('coordinating “Agent draft”')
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
      await expect(page.locator('[data-agent-badge]')).toHaveCount(0)
      expect((await call()).status()).toBe(401)
    } finally {
      await approval.close()
      await peer.close()
      await agent.dispose()
    }
  })
}
