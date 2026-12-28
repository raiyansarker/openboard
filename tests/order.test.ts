import { DatabaseSync } from 'node:sqlite'
import { describe, expect, it } from 'vitest'
import { beforeAt, between, byPosition } from '../src/domain/order'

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
