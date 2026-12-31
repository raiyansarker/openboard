import type { BoardEvent, RoomMessage } from '../../src/domain/model'
import { apiGet, apiPost, apiURL, create, expect, required, test } from './fixtures'

function fromCard(event: BoardEvent) {
  if (event.change.kind !== 'card.put') throw new Error('Expected a card')
  return event.change.card
}

test('concurrent writes use distinct ranks and sequential board revisions', async ({
  initial,
  change,
  snapshot,
}) => {
  const listId = required(initial.lists[0]).id
  const inserts = await Promise.all(
    Array.from({ length: 12 }, (_, i) =>
      change({ type: 'card.create', title: `Work ${i}`, listId }),
    ),
  )
  expect(inserts.map((event) => event.board.revision).sort((a, b) => a - b)).toEqual(
    Array.from({ length: 12 }, (_, i) => i + 1),
  )
  const { cards } = await snapshot()
  expect(cards).toHaveLength(12)
  expect(new Set(cards.map((card) => card.position)).size).toBe(12)

  const left = required(cards[0])
  const right = required(cards[1])
  await Promise.all(
    cards.slice(2).map(({ id }) => change({ type: 'card.move', id, listId, beforeId: right.id })),
  )
  const next = await snapshot()
  expect(next.board.revision).toBe(22)
  expect(next.cards[0]).toEqual(left)
  expect(next.cards.at(-1)).toEqual(right)
  expect(
    next.cards.slice(1, -1).every((c) => c.position > left.position && c.position < right.position),
  ).toBe(true)
  expect(new Set(next.cards.map((card) => card.position)).size).toBe(12)
})

test('moves, edits, stale editors and deletion cascades respect board boundaries', async ({
  initial,
  request,
  url,
  change,
  snapshot,
}) => {
  const source = required(initial.lists[0])
  const destination = required(initial.lists[1])
  const other = await create(request, 'Other board')
  try {
    const card = fromCard(await change({ type: 'card.create', title: 'Sketch', listId: source.id }))
    const foreign = required(other.lists[0])
    for (const data of [
      { type: 'card.move', id: card.id, listId: foreign.id, beforeId: null },
      { type: 'list.delete', id: foreign.id },
      { type: 'card.create', listId: foreign.id, title: 'Invalid' },
    ]) {
      const response = await apiPost(request, url, { data })
      expect(response.status()).toBe(404)
    }
    const misplaced = await apiPost(request, url, {
      data: { type: 'card.move', id: card.id, listId: destination.id, beforeId: card.id },
    })
    expect(misplaced.status()).toBe(409)
    expect((await snapshot()).board.revision).toBe(1)
    const moved = fromCard(
      await change({
        type: 'card.move',
        id: card.id,
        listId: destination.id,
        beforeId: null,
      }),
    )
    expect(moved.version).toBe(card.version)
    const edit = {
      type: 'card.update',
      id: card.id,
      version: card.version,
      fields: { title: 'Revised', dueDate: '2030-02-16', completed: true },
    } as const
    await change(edit)
    const stale = await apiPost(request, url, { data: edit })
    expect(stale.status()).toBe(409)
    // Completing the card also sank it; the snapshot order carries the truth.
    const edited = required((await snapshot()).cards[0])
    expect(edited).toEqual({ ...moved, ...edit.fields, version: 2, position: edited.position })
    await change({ type: 'list.move', id: destination.id, beforeId: source.id })
    expect((await snapshot()).lists[0]?.id).toBe(destination.id)
    await change({ type: 'list.delete', id: destination.id })
    const after = await snapshot()
    expect(after.cards).toEqual([])
    expect(after.board.revision).toBe(5)
    await change({ type: 'board.delete' })
    expect((await apiGet(request, url)).status()).toBe(404)
    const untouched = await apiGet(request, `/api/boards/${other.board.id}`)
    expect(await untouched.json()).toEqual(other)
  } finally {
    await apiPost(request, `/api/boards/${other.board.id}`, { data: { type: 'board.delete' } })
  }
})

test('malformed and cross-origin requests leave the board unchanged', async ({
  request,
  initial,
  url,
  snapshot,
}) => {
  const headers = { 'Content-Type': 'application/json' }
  expect((await apiPost(request, url, { data: '{', headers })).status()).toBe(400)
  expect((await apiPost(request, url, { data: 'not-json' })).status()).toBe(415)
  expect((await apiPost(request, url, { headers, data: 'x'.repeat(140000) })).status()).toBe(413)
  expect(
    (await apiPost(request, url, { data: { type: 'board.rename', title: ' ' } })).status(),
  ).toBe(400)
  expect(
    (
      await apiPost(request, url, {
        headers: { Origin: 'https://unrelated.example' },
        data: { type: 'board.delete' },
      })
    ).status(),
  ).toBe(403)
  expect((await apiGet(request, `${url}/live`)).status()).toBe(426)
  expect((await apiGet(request, '/api/boards/missing')).status()).toBe(404)
  expect(await snapshot()).toEqual(initial)
})

test('board sockets send access, presence and contiguous history or request a fresh snapshot', async ({
  page,
  url,
  change,
}) => {
  await page.goto('/')
  async function catchUp(since: number) {
    return page.evaluate(
      async ({ url, since }) => {
        const messages: RoomMessage[] = []
        const socket = new WebSocket(`${url}/live?since=${since}`)
        try {
          await new Promise<void>((resolve, reject) => {
            socket.addEventListener('error', () => reject(new Error('Socket failed')))
            socket.addEventListener('message', (event) => {
              const message = JSON.parse(event.data) as RoomMessage
              messages.push(message)
              if (message.type === 'ready' || message.type === 'refresh') resolve()
            })
          })
          if (messages[0]?.type !== 'access' || messages[1]?.type !== 'presence') {
            throw new Error('Missing access or presence snapshot')
          }
          return messages.slice(2)
        } finally {
          socket.close()
        }
      },
      { url: apiURL + url, since },
    )
  }
  const a = await change({ type: 'board.rename', title: 'First' })
  const b = await change({ type: 'board.rename', title: 'Second' })
  expect(await catchUp(0)).toEqual([a, b, { type: 'ready', revision: 2 }])
  expect(await catchUp(1)).toEqual([b, { type: 'ready', revision: 2 }])
  expect(await catchUp(2)).toEqual([{ type: 'ready', revision: 2 }])
  expect(await catchUp(5)).toEqual([{ type: 'refresh' }])
  for (let i = 3; i <= 101; i++) await change({ type: 'board.rename', title: `Update ${i}` })
  expect(await catchUp(0)).toEqual([{ type: 'refresh' }])
  expect(await catchUp(1)).toHaveLength(101)
})

test('threads paginate by revision, isolate boards and preserve the editor version', async ({
  initial,
  request,
  url,
  change,
  snapshot,
}) => {
  const listId = required(initial.lists[0]).id
  const card = fromCard(await change({ type: 'card.create', listId, title: 'Discuss' }))
  const path = `${url}/cards/${card.id}/comments`
  const comment = { type: 'comment.create', cardId: card.id } as const
  for (let index = 0; index < 32; index++) {
    await change({
      ...comment,
      body: {
        type: 'doc',
        content: [{ type: 'paragraph', content: [{ type: 'text', text: `Comment ${index}` }] }],
      },
    })
  }
  expect((await snapshot()).cards[0]).toMatchObject({
    commentCount: 32,
    version: 1,
    commentsRevision: 33,
  })
  const recent = await (await apiGet(request, path)).json()
  expect(recent.items).toHaveLength(30)
  expect(recent.more).toBe(true)
  expect(recent.items[0].revision).toBe(33)
  const older = await (await apiGet(request, `${path}?before=${recent.items[29].revision}`)).json()
  expect(older.items).toHaveLength(2)
  expect(older.more).toBe(false)
  expect(older.items[0].revision).toBe(3)
  expect((await apiGet(request, `${path}?before=-1`)).status()).toBe(400)
  expect(
    (
      await apiGet(request, `/api/boards/${crypto.randomUUID()}/cards/${card.id}/comments`)
    ).status(),
  ).toBe(404)
  const remove = { type: 'comment.delete', cardId: card.id, id: recent.items[0].id } as const
  await change(remove)
  expect((await apiPost(request, url, { data: remove })).status()).toBe(404)
  expect((await snapshot()).cards[0]).toMatchObject({ commentCount: 31, version: 1 })
  await change({ type: 'card.delete', id: card.id })
  expect((await apiGet(request, path)).status()).toBe(404)
})

test('completing a card sinks it below the open work and reopening lifts it back', async ({
  initial,
  change,
  snapshot,
}) => {
  const listId = required(initial.lists[0]).id
  const first = fromCard(await change({ type: 'card.create', listId, title: 'First' }))
  await change({ type: 'card.create', listId, title: 'Second' })
  await change({ type: 'card.create', listId, title: 'Third' })
  const order = async () => (await snapshot()).cards.map((card) => card.title)
  await expect.poll(order).toEqual(['First', 'Second', 'Third'])

  await change({
    type: 'card.update',
    id: first.id,
    version: first.version,
    fields: { completed: true },
  })
  await expect.poll(order).toEqual(['Second', 'Third', 'First'])

  // Saving the completed state again keeps the card where it is.
  await change({
    type: 'card.update',
    id: first.id,
    version: first.version + 1,
    fields: { completed: true },
  })
  const saved = await snapshot()
  expect(await order()).toEqual(['Second', 'Third', 'First'])
  expect(saved.board.revision).toBe(5)

  await change({
    type: 'card.update',
    id: first.id,
    version: first.version + 2,
    fields: { completed: false },
  })
  await expect.poll(order).toEqual(['First', 'Second', 'Third'])
})
