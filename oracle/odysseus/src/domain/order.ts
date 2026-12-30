import { generateKeyBetween } from 'fractional-indexing'

export type Ordered = { id: string; position: string }

// Match D1's default BINARY collation. Locale-aware sorting can swap A and a.
export function byPosition(a: Ordered, b: Ordered) {
  return a.position < b.position ? -1 : a.position > b.position ? 1 : 0
}

export function between(left: string | null, right: string | null) {
  if (left !== null && right !== null && left >= right) {
    throw new RangeError('Positions must be in increasing order.')
  }
  return generateKeyBetween(left, right)
}

// A target is the next sibling, or null for the end. Only its ID crosses the wire.
export function beforeAt(items: Ordered[], movingId: string, index: number) {
  return items.filter((item) => item.id !== movingId)[index]?.id ?? null
}
