import type { RichDocument } from './rich-text'
export const colors = [
  'gray',
  'blue',
  'sky',
  'teal',
  'green',
  'lime',
  'amber',
  'orange',
  'red',
  'rose',
  'pink',
  'violet',
] as const
export const listIcons = [
  'none',
  'flag',
  'clock',
  'star',
  'bolt',
  'pin',
  'target',
  'check',
] as const
export type ListIcon = (typeof listIcons)[number]
export const covers = ['fold', 'bloom', 'orbit', 'tide', 'summit', 'weave'] as const
export type Color = (typeof colors)[number]
export type Cover = (typeof covers)[number]
export type Label = { name: string; color: Color }
export type CheckItem = { id: string; text: string; done: boolean }

export type Board = {
  id: string
  title: string
  revision: number
  createdAt: number
  updatedAt: number
}

export type BoardList = {
  id: string
  boardId: string
  title: string
  color: Color
  icon: ListIcon
  position: string
}

export type Card = {
  id: string
  boardId: string
  listId: string
  position: string
  version: number
  title: string
  description: string
  descriptionDoc: RichDocument | null
  commentCount: number
  commentsRevision: number
  labels: Label[]
  cover: Cover | null
  dueDate: string | null
  completed: boolean
  checklist: CheckItem[]
}

export type Snapshot = { board: Board; lists: BoardList[]; cards: Card[] }

export type Change =
  | { kind: 'board.rename' }
  | { kind: 'board.delete' }
  | { kind: 'list.put'; list: BoardList }
  | { kind: 'list.delete'; id: string }
  | { kind: 'card.put'; card: Card }
  | { kind: 'card.delete'; id: string }

export type BoardEvent = { type: 'change'; board: Board; change: Change }

export type RoomMessage =
  | BoardEvent
  | { type: 'ready'; revision: number }
  | { type: 'refresh' }
  | { type: 'presence'; count: number }

export type CardComment = {
  id: string
  cardId: string
  author: string
  body: RichDocument
  createdAt: number
  revision: number
}
export type CommentPage = { items: CardComment[]; more: boolean }
