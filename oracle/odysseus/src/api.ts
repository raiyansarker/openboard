import type { Document } from './board/document'
import type { ListColor, ListIcon } from './board/palette'
import { queryOptions } from '@tanstack/react-query'

export type Session = { id: string; name: string; email: string }
export type Role = 'member' | 'admin' | 'owner'
export type Organization = {
  can: Record<
    | 'rename'
    | 'createBoard'
    | 'inviteMember'
    | 'inviteAdmin'
    | 'revokeInvitation'
    | 'viewInvitations',
    boolean
  >
  id: string
  memberId: string
  name: string
  active: boolean
  role: Role
}
export const covers = ['fold', 'bloom', 'orbit', 'tide', 'summit', 'weave'] as const
export type Cover = (typeof covers)[number]
export const boardPatterns = ['dots', 'grid', 'rules', 'cross', 'none'] as const
export const boardTones = ['paper', 'sand', 'blush', 'mist', 'sky', 'lilac'] as const
export type Board = {
  id: string
  title: string
  revision: number
  pattern: (typeof boardPatterns)[number]
  tone: (typeof boardTones)[number]
  cover: Cover | null
  assigneeId: string | null
  updatedAt: number
}
export type BoardList = {
  id: string
  title: string
  color: ListColor
  icon: ListIcon
  position: string
}
export const labelColors = [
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
export type Label = { name: string; color: (typeof labelColors)[number] }
export type CheckItem = { id: string; text: string; done: boolean }
export type CardDetails = {
  labels: Label[]
  assigneeId: string | null
  dueDate: string | null
  cover: Cover | null
}
export type CardFields = CardDetails & {
  title: string
  completed: boolean
  description: string
  checklist: CheckItem[]
}
export type CardPatch = Partial<Omit<CardFields, 'description'>> & {
  description?: string | Document
}
export type Card = CardFields & {
  id: string
  listId: string
  position: string
  version: number
  descriptionDoc: Document | null
  commentCount: number
  commentsRevision: number
}
export type Person = {
  id: string
  name: string
  email: string
  role: Role
  can: Record<'setMember' | 'setAdmin' | 'setOwner' | 'remove', boolean> & { leave?: boolean }
}
export type BoardAccess = {
  id: string
  role: Role
  can: Record<'deleteList' | 'deleteBoard', boolean>
}
export type Snapshot = {
  organizationId: string
  access: BoardAccess
  board: Board
  lists: BoardList[]
  cards: Card[]
}

export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message)
  }
}

export class Unauthorized extends ApiError {
  constructor() {
    super(401, 'Please sign in again.')
  }
}

function csrfToken() {
  const prefix = 'XSRF-TOKEN='
  const cookie = document.cookie.split('; ').find((item) => item.startsWith(prefix))
  return decodeURIComponent(cookie?.slice(prefix.length) ?? '')
}

export async function api<T = void>(
  path: string,
  body?: object,
  method: 'GET' | 'POST' | 'PATCH' | 'DELETE' = body ? 'POST' : 'GET',
): Promise<T> {
  const headers = new Headers({ Accept: 'application/json' })
  if (method !== 'GET') {
    if (!navigator.onLine) throw new Error('You’re offline. Reconnect and try again.')
    if (!csrfToken()) await api('csrf-cookie')
    headers.set('X-XSRF-TOKEN', csrfToken())
  }
  if (body) headers.set('Content-Type', 'application/json')
  const response = await fetch('/api/' + path, { method, headers, body: JSON.stringify(body) })
  if (response.status === 401) throw new Unauthorized()
  if (!response.ok) {
    const problem = await response.json().catch(() => null)
    const message = problem?.error || problem?.message
    throw new ApiError(
      response.status,
      typeof message === 'string' && response.status < 500
        ? message
        : 'Could not complete the request. Please try again.',
    )
  }
  return response.status === 204 ? (undefined as T) : response.json()
}

export const organizationsQuery = queryOptions({
  queryKey: ['organizations'],
  queryFn: () => api<Organization[]>('organizations'),
})

export const directoryPath = (id: string) => 'boards?organizationId=' + encodeURIComponent(id)

export const directoryQuery = (id: string) =>
  queryOptions({
    queryKey: ['boards', id],
    queryFn: () => api<Board[]>(directoryPath(id)),
    enabled: !!id,
  })

export function membersQuery(organizationId: string) {
  return queryOptions({
    queryKey: ['members', organizationId],
    queryFn: () =>
      api<Person[]>('organizations/' + encodeURIComponent(organizationId) + '/members'),
    staleTime: 0,
    enabled: !!organizationId,
  })
}
