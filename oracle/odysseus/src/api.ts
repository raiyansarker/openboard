import type { ListColor, ListIcon } from './board/palette'
import { queryOptions } from '@tanstack/react-query'

export type Session = { id: string; name: string; email: string }
export type Role = 'member' | 'admin' | 'owner'
export type Organization = {
  id: string
  memberId: string
  name: string
  active: boolean
  role: Role
}
export type Board = { id: string; title: string; revision: number }
export type BoardList = {
  id: string
  title: string
  color: ListColor
  icon: ListIcon
  position: string
}
export type Card = { id: string; listId: string; title: string; position: string; version: number }
export type Snapshot = {
  organizationId: string
  access: { id: string; role: Role }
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
