import { optional, request } from '../client/http'
import { id } from '../domain/commands'
import type { GuestRole } from '../domain/guests'
import type { BoardList, BoardPattern, BoardTone, Card, Cover } from '../domain/model'
import type { RichDocument } from '../domain/rich-text'

// The public and guest projections describe the same board, so one mapper
// serves both. Only display fields are present; the API never sends a
// workspace snapshot to an anonymous or granted reader.
type Shared = {
  board: { title: string; pattern: BoardPattern; tone: BoardTone; cover: Cover | null }
  lists: Pick<BoardList, 'id' | 'title' | 'color' | 'icon'>[]
  cards: (Omit<Card, 'boardId' | 'position' | 'assigneeId' | 'photoCover' | 'commentsRevision'> &
    Partial<
      Pick<Card, 'boardId' | 'position' | 'assigneeId' | 'photoCover' | 'commentsRevision'>
    >)[]
}
type Display = {
  board: Shared['board'] & { coverVersion: null }
  columns: Pick<BoardList, 'id' | 'title' | 'color' | 'icon'>[]
  items: Card[]
}
type Comment = {
  id: string
  parentId: string | null
  author: string
  body: RichDocument
  revision: number
  createdAt: number
}

function display(shared: Shared): Display {
  const { board, lists, cards } = shared
  return {
    // Media cache busting lives on the authenticated cover endpoint; the public
    // projection has no version to offer.
    board: { ...board, coverVersion: null },
    columns: lists,
    // A reader never learns who a card belongs to or where it sits, so the
    // workspace-only fields are filled rather than sent.
    items: cards.map((card) => ({
      ...card,
      boardId: '',
      position: '',
      assigneeId: null,
      photoCover: null,
      commentsRevision: 0,
    })),
  }
}

export async function publicBoard({ data }: { data: string }) {
  if (!id.safeParse(data).success) return null
  const shared = await optional(request<Shared>('/api/public/' + encodeURIComponent(data)))
  return shared ? display(shared) : null
}

export async function guestBoard({ data }: { data: string }) {
  if (!id.safeParse(data).success) return null
  const grant = await optional(
    request<
      | {
          kind: 'pending'
          organization: string
          title: string
          invitedBy: string
          role: GuestRole
          expiresAt: number
        }
      | { kind: 'accepted'; role: GuestRole; snapshot: Shared }
    >('/api/shared/' + encodeURIComponent(data)),
  )
  if (!grant) return null
  return grant.kind === 'accepted'
    ? { kind: 'accepted' as const, role: grant.role, snapshot: display(grant.snapshot) }
    : grant
}

export async function publicComments({
  data,
}: {
  data: { key: string; guest: boolean; cardId: string; before?: number }
}) {
  const scope = data.guest ? '/api/shared/' : '/api/public/'
  const query = data.before ? '?before=' + data.before : ''
  const page = await request<{ items: Comment[] }>(
    scope +
      encodeURIComponent(data.key) +
      '/cards/' +
      encodeURIComponent(data.cardId) +
      '/comments' +
      query,
  )
  return page.items
}
