import type { BoardList, Card } from '../domain/model'
import { beforeAt } from '../domain/order'
import { listMove } from '../domain/placement'

export type BoardTarget = { type: 'list' | 'card'; id: string }

export function focusItem(target: BoardTarget, behavior: ScrollBehavior = 'instant') {
  const item = document.querySelector<HTMLElement>(
    target.type === 'list'
      ? `[data-list-id="${target.id}"] [data-list-handle]`
      : `[data-card-id="${target.id}"] [data-open-card]`,
  )
  item?.focus({ preventScroll: true })
  const surface = target.type === 'card' ? item?.closest('[data-card-id]') : item
  surface?.scrollIntoView({ behavior, block: 'nearest', inline: 'nearest' })
}

// Navigation and movement use the same visible rows, including when filtered.
// An empty destination still has a focusable heading and an insertion point.
export function boardStep(
  lists: BoardList[],
  groups: Map<string, Card[]>,
  list: BoardList,
  card: Card | undefined,
  key: string,
  move: boolean,
) {
  const column = lists.indexOf(list)
  const items = groups.get(list.id) ?? []
  const row = card ? items.indexOf(card) : -1
  const dx = key === 'ArrowLeft' ? -1 : key === 'ArrowRight' ? 1 : 0
  const dy = key === 'ArrowUp' ? -1 : key === 'ArrowDown' ? 1 : 0
  const edge = key === 'Home' || key === 'End'
  if (!dx && !dy && !edge) return
  if (move && edge) return
  const next = edge && !card ? lists.at(key === 'Home' ? 0 : -1) : lists[column + dx]
  if (!next) return
  const destination = groups.get(next.id) ?? []
  const index = edge ? (key === 'Home' ? 0 : destination.length - 1) : row + dy

  if (move) {
    if (!card) return dx ? listMove(lists, list.id, column + dx) : undefined
    if (dy && !destination[index]) return
    return {
      type: 'card.move',
      id: card.id,
      listId: next.id,
      beforeId: beforeAt(destination, card.id, index),
    } as const
  }

  const target = destination[Math.min(index, destination.length - 1)]
  return target
    ? ({ type: 'card', id: target.id } as const)
    : ({ type: 'list', id: next.id } as const)
}
