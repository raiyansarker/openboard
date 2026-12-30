import {
  type APIRequestContext,
  request as newRequest,
  test as base,
  expect,
} from '@playwright/test'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'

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
  const response = await apiPost(request, '/api/boards', { data: { title } })
  expect(response.status()).toBe(201)
  return (await response.json()) as Snapshot
}

async function remove(request: APIRequestContext, id: string) {
  const response = await request.post(`/api/boards/${id}`, { data: { type: 'board.delete' } })
  expect([200, 404]).toContain(response.status())
}

// The app and the API are separate origins, and the dev server no longer
// forwards `/api`, so a request that reaches the API states its address. The
// session cookie is host-scoped rather than port-scoped, so the browser
// context's cookie still travels; the origin header names the app that the API
// expects to hear from, and a spec that tests origin checking overrides it.
type ApiOptions = NonNullable<Parameters<APIRequestContext['post']>[1]>

// The browser client sends the CSRF cookie's value back as a header, and the
// API refuses a mutation without it, so these helpers act the same way. The
// origin header names the app the API expects, and a spec that checks origin
// handling overrides it.
async function headersFor(context: APIRequestContext, extra: ApiOptions['headers'] = {}) {
  const cookies = await context.cookies()
  const token = cookies.find((cookie) => cookie.name === 'XSRF-TOKEN')
  return {
    origin: appURL,
    ...(token ? { 'X-XSRF-TOKEN': decodeURIComponent(token.value) } : {}),
    ...extra,
  }
}

export const appURL = process.env.E2E_BASE_URL ?? 'http://localhost:5173'

// A media read answers with a signed address, and a spec that follows it holds
// an absolute URL, so an address is passed through rather than prefixed twice.
function address(path: string) {
  return /^https?:\/\//.test(path) ? path : `${apiURL}${path}`
}

export async function apiGet(context: APIRequestContext, path: string, options: ApiOptions = {}) {
  const headers = await headersFor(context, options.headers)
  return context.get(address(path), { ...options, headers })
}

export async function apiPost(context: APIRequestContext, path: string, options: ApiOptions = {}) {
  const headers = await headersFor(context, options.headers)
  return context.post(address(path), { ...options, headers })
}

export async function apiPatch(context: APIRequestContext, path: string, options: ApiOptions = {}) {
  const headers = await headersFor(context, options.headers)
  return context.patch(address(path), { ...options, headers })
}

export async function apiDelete(
  context: APIRequestContext,
  path: string,
  options: ApiOptions = {},
) {
  const headers = await headersFor(context, options.headers)
  return context.delete(address(path), { ...options, headers })
}

// A captured session for one actor. The suite needs several signed-in people at
// once (a peer editing the same board, a guest, someone being removed), and
// Agamemnon issues sessions through provider sign-in, so each one is captured
// once with `playwright codegen --save-storage` into tests/e2e/.auth.
export function state(name: string) {
  return join(process.env.E2E_STATE_DIR ?? 'tests/e2e/.auth', `${name}.json`)
}

// The identifiers the seed wrote: the fixtures read as people and team slugs,
// the database stores ULIDs, and these are the join between the two. Read on
// first use, because global setup imports this module before it seeds.
let seeded: { teams: Record<string, string>; members: Record<string, string> } | undefined

function identifiers() {
  seeded ??= JSON.parse(readFileSync(join(dirname(state('x')), 'fixtures.json'), 'utf8')) as {
    teams: Record<string, string>
    members: Record<string, string>
  }
  return seeded
}

export function teamId(slug: string) {
  const id = identifiers().teams[slug]
  if (!id) throw new Error(`No seeded team ${slug}`)
  return id
}

// memberId names a person by the actor the specs sign in as and the team they
// act in: memberId('peer', 'one') is the membership the UI shows as Robin.
export function memberId(actor: string, team = 'one') {
  const id = identifiers().members[`${actor}/${team}`]
  if (!id) throw new Error(`No seeded membership ${actor} in ${team}`)
  return id
}

export const test = base.extend<{
  api: APIRequestContext
  initial: Snapshot
  url: string
  change: (command: Command) => Promise<BoardEvent>
  snapshot: () => Promise<Snapshot>
}>({
  // oxlint-disable-next-line -- Playwright requires a destructuring first argument
  api: async ({ storageState }, use) => {
    // The same session the page uses, including a `test.use` override for this
    // file. Mutations carry the CSRF token the browser client sends, which is
    // the cookie's value.
    const token = csrfToken(storageState)
    const context = await newRequest.newContext({
      baseURL: apiURL,
      storageState,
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
