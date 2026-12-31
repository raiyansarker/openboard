import { describe, expect, it } from 'vitest'
import { boardCommand, createBoardInput } from '../src/domain/commands'
import type { BoardEvent, Card, Snapshot } from '../src/domain/model'
import { applyEvent, canReplay } from '../src/domain/sync'

const board = {
  id: crypto.randomUUID(),
  title: 'Test',
  revision: 3,
  updatedAt: 0,
  createdAt: 0,
  pattern: 'dots',
  tone: 'paper',
  cover: null,
  coverVersion: null,
  published: false,
  assigneeId: null,
} as const
const list = {
  id: crypto.randomUUID(),
  boardId: board.id,
  title: 'Open',
  position: 'a0',
  color: 'blue',
  icon: 'none',
} as const
const card: Card = {
  id: crypto.randomUUID(),
  boardId: board.id,
  listId: list.id,
  title: 'Card',
  position: 'a1',
  description: '',
  descriptionDoc: null,
  commentCount: 0,
  commentsRevision: 0,
  labels: [],
  checklist: [],
  cover: null,
  photoCover: null,
  dueDate: null,
  assigneeId: null,
  completed: false,
  version: 1,
}
const snapshot: Snapshot = { board, lists: [list], cards: [card] }
const event: BoardEvent = {
  type: 'change',
  board: { ...board, revision: 4 },
  change: { kind: 'card.put', card: { ...card, title: 'Updated', version: 2 } },
}

describe('live updates', () => {
  it('accepts each revision once, regardless of HTTP / socket delivery order', () => {
    const updated = applyEvent(snapshot, event)
    expect(updated).toMatchObject({ cards: [{ title: 'Updated', version: 2 }] })
    if (typeof updated === 'string') throw new Error('Expected a snapshot')
    expect(applyEvent(updated, event)).toBe(updated)
    expect(snapshot.cards[0]?.title).toBe('Card')
    expect(applyEvent(snapshot, { ...event, board: { ...board, revision: 10 } })).toBe('gap')
    expect(applyEvent(snapshot, { ...event, board: { ...event.board, id: 'different' } })).toBe(
      snapshot,
    )
  })

  it('mirrors cascading deletes without losing unrelated lists', () => {
    const second = { ...list, id: 'other', position: 'a1' }
    const updated = applyEvent(
      { ...snapshot, lists: [list, second] },
      {
        ...event,
        change: { kind: 'list.delete', id: list.id },
      },
    )
    expect(updated).toEqual({ board: event.board, lists: [second], cards: [] })
    expect(applyEvent(snapshot, { ...event, change: { kind: 'board.delete' } })).toBe('deleted')
  })

  it('requires an unbroken replay window through the D1 revision', () => {
    expect(canReplay(4, 4, [])).toBe(true)
    expect(canReplay(4, 6, [{ revision: 5 }, { revision: 6 }])).toBe(true)
    expect(canReplay(3, 6, [{ revision: 5 }, { revision: 6 }])).toBe(false)
    expect(canReplay(4, 6, [{ revision: 5 }, { revision: 7 }])).toBe(false)
    expect(canReplay(5, 4, [])).toBe(false)
    expect(canReplay(-1, 0, [])).toBe(false)
  })
})

describe('public command validation', () => {
  it('accepts independent list appearance edits and keeps card label colors separate', () => {
    const update = { type: 'list.update', id: list.id }
    expect(boardCommand.safeParse(update).success).toBe(false)
    for (const patch of [{ color: 'plum' }, { icon: 'rocket' }, { title: 'Plan' }]) {
      expect(boardCommand.parse({ ...update, ...patch })).toEqual({ ...update, ...patch })
    }
    expect(boardCommand.safeParse({ ...update, icon: 'unavailable' }).success).toBe(false)
    expect(boardCommand.safeParse({ ...update, color: '#ffff00' }).success).toBe(false)
    expect(
      boardCommand.safeParse({
        type: 'card.update',
        id: card.id,
        version: 1,
        fields: { labels: [{ name: 'Work', color: 'plum' }] },
      }).success,
    ).toBe(false)
  })

  it('trims input and supplies a usable default template', () => {
    expect(createBoardInput.parse({ title: '  New work ' })).toEqual({
      title: 'New work',
      template: 'kanban',
    })
    expect(createBoardInput.safeParse({ title: '   ' }).success).toBe(false)
  })

  it('rejects client order keys, invalid dates and format errors', () => {
    const move = { type: 'card.move', id: card.id, listId: list.id, beforeId: null }
    expect(boardCommand.safeParse(move).success).toBe(true)
    expect(boardCommand.safeParse({ ...move, position: 'a0' }).success).toBe(false)
    const update = { type: 'card.update', id: card.id, version: 1 }
    for (const fields of [
      {},
      { dueDate: '2026-02-29' },
      { description: 'x'.repeat(8001) },
      { cover: 'unknown' },
      { title: '   ' },
      { listId: list.id },
    ]) {
      expect(boardCommand.safeParse({ ...update, fields }).success).toBe(false)
    }
  })
})

it('replays an archive once and restores the original card', () => {
  const done = { ...card, completed: true, completedAt: 100 }
  const archived: BoardEvent = {
    ...event,
    change: { kind: 'cards.archived', ids: [card.id], at: 200 },
  }
  const next = applyEvent({ ...snapshot, cards: [done] }, archived)
  if (typeof next === 'string') throw new Error(next)
  expect(next.cards).toEqual([{ ...done, archivedAt: 200, version: 2 }])
  expect(applyEvent(next, archived)).toBe(next)
  const bulk = applyEvent(next, {
    ...event,
    board: { ...board, revision: 5 },
    change: { kind: 'cards.restored', ids: [card.id] },
  })
  if (typeof bulk === 'string') throw new Error(bulk)
  expect(bulk.cards).toEqual([{ ...done, version: 3 }])
  const restored = { ...done, version: 3 }
  expect(
    applyEvent(next, {
      ...event,
      board: { ...board, revision: 5 },
      change: { kind: 'card.put', card: restored },
    }),
  ).toMatchObject({ cards: [restored] })
})
