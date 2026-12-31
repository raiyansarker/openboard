import type { BoardEvent, Snapshot } from './model'
import { byPosition } from './order'

function put<T extends { id: string; position: string }>(items: T[], item: T) {
  return [...items.filter((value) => value.id !== item.id), item].sort(byPosition)
}

// HTTP acknowledgements and WebSocket messages may arrive in either order.
export function applyEvent(state: Snapshot, event: BoardEvent): Snapshot | 'gap' | 'deleted' {
  const { board, change } = event
  if (board.id !== state.board.id || board.revision <= state.board.revision) return state
  if (change.kind === 'board.delete') return 'deleted'
  if (board.revision !== state.board.revision + 1) return 'gap'

  const next = { ...state, board }
  switch (change.kind) {
    case 'board.update':
      return next
    case 'list.put':
      return { ...next, lists: put(state.lists, change.list) }
    case 'list.delete':
      return {
        ...next,
        lists: state.lists.filter((l) => l.id !== change.id),
        cards: state.cards.filter((c) => c.listId !== change.id),
      }
    case 'card.put':
      // The replay window can still contain cards created before assignments.
      return {
        ...next,
        cards: put(state.cards, { ...change.card, assigneeId: change.card.assigneeId ?? null }),
      }
    case 'cards.restored':
    case 'cards.archived': {
      const archivedAt = change.kind === 'cards.archived' ? change.at : undefined
      const ids = new Set(change.ids)
      return {
        ...next,
        cards: state.cards.map((card) =>
          ids.has(card.id) ? { ...card, archivedAt, version: card.version + 1 } : card,
        ),
      }
    }
    case 'card.delete':
      return { ...next, cards: state.cards.filter((c) => c.id !== change.id) }
  }
}

export function canReplay(since: number, current: number, rows: { revision: number }[]) {
  return (
    since >= 0 &&
    current - since === rows.length &&
    rows.every((row, i) => row.revision === since + i + 1)
  )
}
