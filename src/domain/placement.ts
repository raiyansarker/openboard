import type { BoardList, Card } from './model'
import { beforeAt } from './order'

export type Placement = { id: string; listId: string; beforeId: string | null }
export type ListPlacement = Pick<Placement, 'id' | 'beforeId'>

export function listMove(lists: BoardList[], id: string, index: number) {
  if (!lists[index] || lists[index].id === id || !lists.some((list) => list.id === id)) return
  return { type: 'list.move', id, beforeId: beforeAt(lists, id, index) } as const
}

// Keep the drop in place until its revision arrives. A deleted list or
// neighbour invalidates the preview without disturbing the remaining lists.
export function projectLists(lists: BoardList[], move?: ListPlacement) {
  if (!move) return lists
  const item = lists.find((list) => list.id === move.id)
  if (!item) return lists
  const rest = lists.filter((list) => list !== item)
  const index =
    move.beforeId === null ? rest.length : rest.findIndex((list) => list.id === move.beforeId)
  if (index < 0) return lists
  rest.splice(index, 0, item)
  return rest
}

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
