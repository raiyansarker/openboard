import { type APIRequestContext, test as base, expect } from '@playwright/test'
import { join } from 'node:path'

import type { Command } from '../../src/domain/commands'
import type { BoardEvent, Snapshot } from '../../src/domain/model'

export function required<T>(value: T | undefined) {
  if (value === undefined) throw new Error('Expected a test record')
  return value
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
  initial: Snapshot
  url: string
  change: (command: Command) => Promise<BoardEvent>
  snapshot: () => Promise<Snapshot>
}>({
  initial: async ({ request }, use) => {
    const initial = await create(request, `Test ${crypto.randomUUID().slice(0, 8)}`)
    await use(initial)
    await remove(request, initial.board.id)
  },
  url: async ({ initial }, use) => use(`/api/boards/${initial.board.id}`),
  change: async ({ request, url }, use) => {
    await use(async (command) => {
      const response = await request.post(url, { data: command })
      expect(response.status(), await response.text()).toBe(200)
      return (await response.json()) as BoardEvent
    })
  },
  snapshot: async ({ request, url }, use) => {
    await use(async () => {
      const response = await request.get(url)
      expect(response.status()).toBe(200)
      return (await response.json()) as Snapshot
    })
  },
})

export { expect }
