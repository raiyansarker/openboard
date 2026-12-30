import type { GuestRole } from '../domain/guests'
import type { Board, BoardList, Card, CardComment, Cover } from '../domain/model'
import { optional, request } from './http'

type Projection = {
  board: Pick<Board, 'title' | 'pattern' | 'tone' | 'coverVersion'> & { cover: Cover }
  lists: Pick<BoardList, 'id' | 'title' | 'color' | 'icon'>[]
  cards: Omit<Card, 'boardId' | 'position' | 'assigneeId'>[]
}
type GuestAccess =
  | {
      kind: 'pending'
      title: string
      invitedBy: string
      organization: string
      role: GuestRole
      expiresAt: number
    }
  | { kind: 'accepted'; role: GuestRole; snapshot: Projection }

function display({ board, lists, cards }: Projection) {
  return { board, columns: lists, items: cards }
}

export async function publicBoard({ data }: { data: string }) {
  const view = await optional(request<Projection>('/api/public/' + encodeURIComponent(data)))
  return view && display(view)
}

export async function guestBoard({ data }: { data: string }) {
  const grant = await optional(request<GuestAccess>('/api/shared/' + encodeURIComponent(data)))
  return grant?.kind === 'accepted' ? { ...grant, snapshot: display(grant.snapshot) } : grant
}

export async function publicComments({
  data,
}: {
  data: { key: string; guest: boolean; cardId: string; before?: number }
}) {
  const path =
    '/api/' +
    (data.guest ? 'shared' : 'public') +
    '/' +
    encodeURIComponent(data.key) +
    '/cards/' +
    data.cardId +
    '/comments' +
    (data.before ? '?before=' + data.before : '')
  const page = await request<{ items: Omit<CardComment, 'reactions' | 'memberId' | 'cardId'>[] }>(
    path,
  )
  return page.items
}
