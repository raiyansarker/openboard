import {
  type APIRequestContext,
  request as newRequest,
  test as base,
  expect,
} from '@playwright/test'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

import type { Command } from '../../src/domain/commands'
import type { BoardEvent, Snapshot } from '../../src/domain/model'

export function required<T>(value: T | undefined) {
  if (value === undefined) throw new Error('Expected a test record')
  return value
}

// The API is its own origin: the dev server serves the app and nothing else, so
// a request fixture pointed at the page origin would answer 406.
export const apiURL = process.env.E2E_API_URL ?? 'http://localhost:8000'

// The CSRF token a browser sends is the XSRF cookie's value, so read it out of
// the same storage state the spec signs in with.
function csrfToken(state: unknown) {
  const source = typeof state === 'string' ? JSON.parse(readFileSync(state, 'utf8')) : state
  const cookie = (
    source as { cookies?: { name: string; value: string }[] } | undefined
  )?.cookies?.find((entry) => entry.name === 'XSRF-TOKEN')
  return cookie ? decodeURIComponent(cookie.value) : undefined
}

export async function create(request: APIRequestContext, title: string) {
  const response = await request.post('/api/boards', { data: { title } })
  expect(response.status()).toBe(201)
  return (await response.json()) as Snapshot
}

async function remove(request: APIRequestContext, id: string) {
  const response = await request.post(`/api/boards/${id}`, { data: { type: 'board.delete' } })
  expect([200, 404]).toContain(response.status())
}

// A captured session for one actor. The suite needs several signed-in people at
// once (a peer editing the same board, a guest, someone being removed), and
// Agamemnon issues sessions through provider sign-in, so each one is captured
// once with `playwright codegen --save-storage` into tests/e2e/.auth.
export function state(name: string) {
  return join(process.env.E2E_STATE_DIR ?? 'tests/e2e/.auth', `${name}.json`)
}

export const test = base.extend<{
  api: APIRequestContext
  initial: Snapshot
  url: string
  change: (command: Command) => Promise<BoardEvent>
  snapshot: () => Promise<Snapshot>
}>({
  api: async (_, use) => {
    // The same session the page uses: the spec's storage state is part of the
    // project options, so the API context reads it from there. Mutations carry
    // the CSRF token the browser client sends, which is the cookie's value.
    const state = test.info().project.use.storageState
    const token = csrfToken(state)
    const context = await newRequest.newContext({
      baseURL: apiURL,
      storageState: state,
      extraHTTPHeaders: token ? { 'X-XSRF-TOKEN': token } : {},
    })
    await use(context)
    await context.dispose()
  },
  initial: async ({ api }, use) => {
    const initial = await create(api, `Test ${crypto.randomUUID().slice(0, 8)}`)
    await use(initial)
    await remove(api, initial.board.id)
  },
  url: async ({ initial }, use) => use(`/api/boards/${initial.board.id}`),
  change: async ({ api, url }, use) => {
    await use(async (command) => {
      const response = await api.post(url, { data: command })
      expect(response.status(), await response.text()).toBe(200)
      return (await response.json()) as BoardEvent
    })
  },
  snapshot: async ({ api, url }, use) => {
    await use(async () => {
      const response = await api.get(url)
      expect(response.status()).toBe(200)
      return (await response.json()) as Snapshot
    })
  },
})

export { expect }
