import { expect, it } from 'vitest'
import { boardCommand } from '../src/domain/commands'
import { canEditAsGuest } from '../src/domain/guests'
import { cardAssignees } from '../src/domain/model'

it('reads old assignments and respects an explicitly cleared selection', () => {
  expect(cardAssignees({ assigneeId: 'a' })).toEqual(['a'])
  expect(cardAssignees({ assigneeId: 'a', assigneeIds: [] })).toEqual([])
  expect(cardAssignees({ assigneeId: 'a', assigneeIds: ['a', 'b'] })).toEqual(['a', 'b'])
})

it('accepts one assignment field with unique people and denies guest changes', () => {
  const id = crypto.randomUUID()
  for (const command of [
    (fields: object) => ({ type: 'card.create', listId: id, title: 'Review', ...fields }),
    (fields: object) => ({ type: 'card.update', id, version: 1, fields }),
  ]) {
    for (const assigneeIds of [[], ['a', 'b']]) {
      const parsed = boardCommand.parse(command({ assigneeIds }))
      expect(canEditAsGuest('editor', parsed)).toBe(false)
    }
    for (const invalid of [
      { assigneeIds: ['a', 'A'] },
      { assigneeIds: null },
      { assigneeIds: [], assigneeId: null },
    ]) {
      expect(boardCommand.safeParse(command(invalid)).success).toBe(false)
    }
  }
})
