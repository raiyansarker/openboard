import { DatabaseSync } from 'node:sqlite'
import { describe, expect, it } from 'vitest'
import type { BoardList } from '../src/domain/model'
import { beforeAt, between, byPosition } from '../src/domain/order'
import { listMove, projectLists } from '../src/domain/placement'

describe('fractional order', () => {
  it('supports an empty sequence, either end, and repeated splits of one gap', () => {
    const left = between(null, null)
    const right = between(left, null)
    const first = between(null, left)
    expect(first < left && left < right).toBe(true)
    let upper = right
    for (let i = 0; i < 250; i++) {
      const key = between(left, upper)
      expect(left < key && key < upper).toBe(true)
      upper = key
    }
    expect(upper.length).toBeGreaterThan(left.length)
    expect(() => between(right, left)).toThrow(RangeError)
    expect(() => between(left, left)).toThrow(RangeError)
  })

  it('preserves the same order in SQLite and the browser after mixed insertions', () => {
    const db = new DatabaseSync(':memory:')
    try {
      db.exec('create table items (id text primary key, position text unique)')
      const insert = db.prepare('insert into items values (?, ?)')
      const items: { id: string; position: string }[] = []
      for (let i = 0; i < 600; i++) {
        const index = (i * 41 + (i % 11) * 83) % (items.length + 1)
        const key = between(items[index - 1]?.position ?? null, items[index]?.position ?? null)
        insert.run(String(i), key)
        items.splice(index, 0, { id: String(i), position: key })
      }
      expect([...items].reverse().sort(byPosition)).toEqual(items)
      expect(db.prepare('select id, position from items order by position').all()).toEqual(items)
    } finally {
      db.close()
    }
  })

  it('removes the moving sibling before translating a numeric position', () => {
    const items = ['a0', 'a1', 'a2'].map((position) => ({ id: position, position }))
    expect(beforeAt(items, 'a0', 1)).toBe('a2')
    expect(beforeAt(items, 'a2', 0)).toBe('a0')
    expect(beforeAt(items, 'a0', 2)).toBeNull()
  })
})

describe('list placement', () => {
  const lists: BoardList[] = ['A', 'B', 'C', 'D'].map((id, index) => ({
    id,
    title: id,
    boardId: 'board',
    color: 'gray',
    icon: 'none',
    position: `a${index}`,
  }))

  it('projects either direction using the same next sibling as the server', () => {
    const right = listMove(lists, 'A', 2)
    expect(right).toEqual({ type: 'list.move', id: 'A', beforeId: 'D' })
    expect(projectLists(lists, right).map((list) => list.id)).toEqual(['B', 'C', 'A', 'D'])
    const left = listMove(lists, 'D', 0)
    expect(left?.beforeId).toBe('A')
    expect(projectLists(lists, left)[0]).toBe(lists[3])
    expect(listMove(lists, 'A', 3)?.beforeId).toBeNull()
    expect(lists.map((list) => list.id)).toEqual(['A', 'B', 'C', 'D'])
  })

  it('ignores no-ops, boundaries and destinations removed by collaborators', () => {
    expect(listMove(lists, 'B', 1)).toBeUndefined()
    expect(listMove(lists, 'A', -1)).toBeUndefined()
    expect(listMove(lists, 'D', 4)).toBeUndefined()
    expect(listMove(lists, 'missing', 0)).toBeUndefined()
    const updated = lists.slice(0, 3)
    expect(projectLists(updated, listMove(lists, 'A', 2))).toBe(updated)
    expect(projectLists(updated, listMove(lists, 'D', 0))).toBe(updated)
  })
})
