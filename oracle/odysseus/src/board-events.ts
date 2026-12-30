import type { Board, BoardAccess, BoardList, Card, CardDetails, CardFields, Snapshot } from './api'

export type BoardCommand =
  | { type: 'board.rename'; title: string }
  | { type: 'list.create'; title: string; color: BoardList['color']; icon?: BoardList['icon'] }
  | ({ type: 'list.update'; id: string } & Partial<Pick<BoardList, 'title' | 'color' | 'icon'>>)
  | { type: 'list.delete' | 'card.delete'; id: string }
  | { type: 'board.delete' }
  | { type: 'board.assign'; assigneeId: string | null }
  | ({ type: 'board.design' } & Partial<Pick<Board, 'cover' | 'tone' | 'pattern'>>)
  | ({ type: 'card.create'; title: string; listId: string } & Partial<CardDetails>)
  | { type: 'card.update'; id: string; version: number; fields: Partial<CardFields> }
  | { type: 'list.move'; id: string; beforeId: string | null }
  | { type: 'card.move'; id: string; listId: string; beforeId: string | null }

export type Submit = (command: BoardCommand) => Promise<BoardEvent>

export type Participant = { id: string; name: string }

export type BoardEvent = {
  type: 'change'
  board: Board
  change:
    | { kind: 'board.update' }
    | { kind: 'board.delete' }
    | { kind: 'list.put'; list: BoardList }
    | { kind: 'list.delete'; id: string }
    | { kind: 'card.put'; card: Card }
    | { kind: 'card.delete'; id: string }
}

export type RoomMessage =
  | BoardEvent
  | { type: 'ready'; revision: number }
  | { type: 'refresh' }
  | ({ type: 'access'; memberId: string } & Omit<BoardAccess, 'id'>)
  | { type: 'presence'; people: Participant[] }

function put<T extends { id: string; position: string }>(items: T[], item: T) {
  return [...items.filter((current) => current.id !== item.id), item].sort((a, b) =>
    a.position < b.position ? -1 : a.position > b.position ? 1 : 0,
  )
}

// The POST response and the WebSocket frame can arrive in either order.
export function applyEvent(current: Snapshot, { board, change }: BoardEvent): Snapshot | null {
  if (board.id !== current.board.id || board.revision <= current.board.revision) return current
  if (board.revision !== current.board.revision + 1) return null
  const next = { ...current, board }
  switch (change.kind) {
    case 'board.update':
      return next
    case 'list.put':
      return { ...next, lists: put(current.lists, change.list) }
    case 'list.delete':
      return {
        ...next,
        lists: current.lists.filter((item) => item.id !== change.id),
        cards: current.cards.filter((item) => item.listId !== change.id),
      }
    case 'card.put':
      return { ...next, cards: put(current.cards, change.card) }
    case 'card.delete':
      return { ...next, cards: current.cards.filter((item) => item.id !== change.id) }
    default:
      return null
  }
}
