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

// Each column of the list palette runs from a tint to a shade. Keep the
// original names valid on existing boards and leave card labels independent.
export const listPalette = {
  blush: '#fbc1ce',
  peach: '#ffceb1',
  butter: '#ffe595',
  pear: '#d1e990',
  mint: '#9ee8cc',
  ice: '#b3ddff',
  lavender: '#dacafa',
  mist: '#dcdedc',
  pink: '#ee69a7',
  coral: '#ff886d',
  honey: '#ffc341',
  lime: '#92c43e',
  aqua: '#3fcdbd',
  sky: '#3eb4f1',
  lilac: '#ba8bf4',
  silver: '#acb3b6',
  rose: '#ed456a',
  orange: '#f28734',
  amber: '#eda51b',
  grass: '#52b35b',
  teal: '#0ca79b',
  blue: '#3885f6',
  violet: '#8b6bdc',
  gray: '#858680',
  red: '#d63238',
  rust: '#d45b2d',
  gold: '#be8014',
  green: '#379a75',
  ocean: '#087c8c',
  cobalt: '#345bd4',
  purple: '#8545b6',
  slate: '#536276',
  berry: '#942352',
  brick: '#9b422b',
  bronze: '#83572a',
  olive: '#536924',
  pine: '#15564e',
  navy: '#243e77',
  plum: '#55366e',
  charcoal: '#343432',
} as const
export type ListColor = keyof typeof listPalette
export const listColors = Object.keys(listPalette) as [ListColor, ...ListColor[]]

// Deep entries only, so white initials stay legible on an avatar chip. Kept
// separate from the list palette, which also holds pale tints for surfaces.
// The order is chosen so consecutive entries differ most in hue, because a
// clash in the presence stack moves to the next free entry.
export const avatarColors = [
  'berry',
  'ocean',
  'purple',
  'brick',
  'navy',
  'cobalt',
  'red',
  'plum',
] as const satisfies readonly ListColor[]

export function avatarColor(seed: string) {
  let hash = 0
  for (const char of seed) hash = (hash * 31 + char.charCodeAt(0)) >>> 0
  return avatarColors[hash % avatarColors.length] ?? 'plum'
}

export function initials(name: string) {
  return name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => Array.from(part)[0]?.toUpperCase() ?? '')
    .join('')
}

// Imported account names can be longer than the editable profile field.
export function boardName(name: string) {
  return (
    name
      .trim()
      .slice(0, 80)
      .replace(/[\uD800-\uDBFF]$/, '') || 'Member'
  )
}

export const listIcons = [
  'none',
  'inbox',
  'list',
  'backlog',
  'calendar',
  'clock',
  'flag',
  'play',
  'progress',
  'empty',
  'quarter',
  'half',
  'threequarter',
  'full',
  'pause',
  'warning',
  'lock',
  'eye',
  'check',
  'star',
  'heart',
  'bookmark',
  'tag',
  'pin',
  'target',
  'bolt',
  'spark',
  'lightbulb',
  'bug',
  'code',
  'rocket',
  'chat',
  'people',
  'edit',
  'image',
  'globe',
  'send',
  'home',
  'folder',
  'box',
  'archive',
  'coffee',
  'trophy',
] as const
export type ListIcon = (typeof listIcons)[number]

export const workflowLists = [
  { title: 'To do', color: 'gray', icon: 'empty' },
  { title: 'In progress', color: 'orange', icon: 'half' },
  { title: 'In review', color: 'violet', icon: 'threequarter' },
  { title: 'Done', color: 'green', icon: 'check' },
] as const

export const covers = ['fold', 'bloom', 'orbit', 'tide', 'summit', 'weave'] as const
// Board appearance: the paper the columns sit on and the texture printed over
// it. Both live on the board row so every client paints the same surface.
export const boardPatterns = ['dots', 'grid', 'rules', 'cross', 'none'] as const
export const boardTones = ['paper', 'sand', 'blush', 'mist', 'sky', 'lilac'] as const
export type Color = (typeof colors)[number]
export type Cover = (typeof covers)[number]
export type Label = { name: string; color: Color }
export type CheckItem = { id: string; text: string; done: boolean }

export type BoardPattern = (typeof boardPatterns)[number]
export type BoardTone = (typeof boardTones)[number]

export type Board = {
  assigneeId: string | null
  published: boolean
  id: string
  title: string
  revision: number
  createdAt: number
  updatedAt: number
  pattern: BoardPattern
  tone: BoardTone
  // A chosen picture for the board; null keeps the identifier derived from the
  // board id, so boards created before pictures existed still get one.
  cover: Cover | null
  // Timestamp of an uploaded picture, which also busts its cache. Null means the
  // board uses the preset above.
  coverVersion: number | null
}

export type BoardList = {
  id: string
  boardId: string
  title: string
  color: ListColor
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
  // A photo uploaded with the card, shown as its cover. Null means the card
  // uses the preset above, if any.
  photoCover: string | null
  dueDate: string | null
  assigneeId: string | null
  assigneeIds?: string[]
  completed: boolean
  completedAt?: number
  archivedAt?: number
  checklist: CheckItem[]
}

export type Snapshot = { board: Board; lists: BoardList[]; cards: Card[] }

export type Change =
  | { kind: 'board.update' }
  | { kind: 'board.delete' }
  | { kind: 'list.put'; list: BoardList }
  | { kind: 'list.delete'; id: string }
  | { kind: 'card.put'; card: Card }
  | { kind: 'cards.restored'; ids: string[] }
  | { kind: 'cards.archived'; ids: string[]; at: number }
  | { kind: 'card.delete'; id: string }

export type BoardEvent = { type: 'change'; board: Board; change: Change }

// Presence identifies a person, not a socket: tabs are merged by id.
export type Participant = { id: string; name: string; color?: ListColor }

// Separate from attendance: the approving member may have no open tabs.
export type AgentActivity = {
  id: string
  memberId: string
  name: string
  client: string
  action: 'viewing' | 'editing' | 'coordinating'
  pending?: boolean
  tool?:
    | 'create_card'
    | 'update_card'
    | 'find_available_work'
    | 'list_assignees'
    | 'request_assignment'
    | 'assign_card'
    | 'claim_card'
    | 'move_card'
    | 'report_blocker'
    | 'post_handoff'
    | 'post_comment'
    | null
  cardId: string | null
}

export type ChatMention = { memberId: string; start: number; end: number }

// A board-scoped message from someone who is here now. The room stamps the
// author from the authenticated membership, never from the frame.
export type ChatMessage = {
  mentions?: ChatMention[]
  id: string
  memberId: string
  name: string
  color?: ListColor
  text: string
  at: number
}

export type RoomMessage =
  | BoardEvent
  | { type: 'access'; memberId: string; role: string }
  | { type: 'ready'; revision: number }
  | { type: 'refresh' }
  | { type: 'presence'; people: Participant[]; agents?: AgentActivity[] }
  | { type: 'chat'; messages: ChatMessage[] }
  | { type: 'chat'; message: ChatMessage }

// A small fixed set keeps the row compact and the picker honest.
export const reactions = ['👍', '❤️', '🎉', '👀'] as const
export type Reaction = {
  emoji: (typeof reactions)[number]
  author: string
  // Historic reactions only have a label. Never guess their owner from that label.
  memberId?: string
}

export type CardComment = {
  agent?: string
  blockerId?: string
  id: string
  cardId: string
  author: string
  memberId: string | null
  body: RichDocument
  createdAt: number
  revision: number
  reactions: Reaction[]
  parentId: string | null
}
export type CommentPage = { items: CardComment[]; more: boolean }

// Old replay events contain only the single assignment field.
export function cardAssignees(card: Partial<Pick<Card, 'assigneeIds' | 'assigneeId'>>) {
  return card.assigneeIds ?? (card.assigneeId ? [card.assigneeId] : [])
}
