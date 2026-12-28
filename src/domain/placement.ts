import type { BoardList, Card } from './model'

export type Placement = { id: string; listId: string; beforeId: string | null }

// Project a possible drop without changing the D1 snapshot or inventing a rank.
// If a collaborator removes the destination, the canonical order wins.
export function groupCards(lists: BoardList[], cards: Card[], move?: Placement) {
  const groups = new Map<string, Card[]>(lists.map((list) => [list.id, []]))
  for (const card of cards) groups.get(card.listId)?.push(card)
  if (!move) return groups
  const item = cards.find((card) => card.id === move.id)
  const destination = groups.get(move.listId)
  if (!item || !destination || item.id === move.beforeId) return groups
  const source = groups.get(item.listId)
  if (!source || (move.beforeId && !destination.some((c) => c.id === move.beforeId))) return groups
  source.splice(source.indexOf(item), 1)
  const index = move.beforeId
    ? destination.findIndex((c) => c.id === move.beforeId)
    : destination.length
  destination.splice(index, 0, item)
  return groups
}
