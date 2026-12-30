import { redirect } from '@tanstack/react-router'
import { ApiError, optional, request, singleFlight } from '../client/http'
import { id } from '../domain/commands'
import { boardName, type Board, type BoardList, type Card, type Snapshot } from '../domain/model'

// The shapes Agamemnon returns differ from the Worker only where the server
// deliberately keeps something out of a payload. Everything else is passed
// straight through so the components stay as they are.
type Team = {
  id: string
  memberId: string
  name: string
  slug: string
  logo: string | null
  role: string
  active: boolean
  members: number
  boards: number
}
type Account = { id: string; name: string; email: string; image: string | null }
type ApiBoard = Omit<Board, 'publicId'> & { published: boolean }
type ApiSnapshot = { board: ApiBoard; lists: BoardList[]; cards: Card[] }
type Assignment = Pick<Card, 'id' | 'title' | 'dueDate' | 'completed' | 'version' | 'boardId'> & {
  board: string
  list: string
  color: BoardList['color']
}

const account = singleFlight(async () => {
  try {
    return await request<Account>('/api/session')
  } catch (error) {
    if (error instanceof ApiError && error.status === 401) return null
    throw error
  }
})
const teams = singleFlight(() => request<Team[]>('/api/organizations'))
const teamPath = (organizationId: string) =>
  '/api/organizations/' + encodeURIComponent(organizationId)
const directoryPath = (organizationId: string) =>
  '/api/boards?organizationId=' + encodeURIComponent(organizationId)

async function workspace() {
  // Prerendering runs the root loader without a browser or a session, so it must
  // not reach the API. Treat it as signed out and let the shell render.
  if (typeof window === 'undefined') return { me: null, active: undefined }
  // A guest has no organizations to ask for, and the API answers 401 rather than
  // an empty list, so the session decides before anything else is read.
  const me = await account()
  if (!me) return { me: null, active: undefined }
  const list = await teams()
  return { me, active: list.find((team) => team.active) }
}

async function requireMembership() {
  const { me, active } = await workspace()
  if (!me) throw redirect({ to: '/login' })
  if (!active) throw redirect({ to: '/onboarding' })
  return {
    userId: me.id,
    memberId: active.memberId,
    organizationId: active.id,
    organizationName: active.name,
    role: active.role,
    name: me.name,
    email: me.email,
    image: me.image,
    logo: active.logo,
  }
}

export const loginOptions = () => request<('google' | 'github')[]>('/api/auth/providers')

export async function accessState() {
  const { me, active } = await workspace()
  if (!me || !active)
    return {
      state: me ? 'onboarding' : 'guest',
      organizationId: null,
      viewer: null,
      navigation: null,
    }
  return {
    state: 'member',
    navigation: {
      account: { name: me.name, image: me.image, email: me.email },
      organization: { name: active.name, logo: active.logo },
    },
    organizationId: active.id,
    viewer: { id: active.memberId, name: boardName(me.name), role: active.role },
  }
}

export async function organizationDirectory() {
  const teams = await requireMembershipTeams()
  return teams
    .map(({ id, name, slug, logo, role, members, boards }) => ({
      id,
      name,
      slug,
      logo,
      role,
      members,
      boards,
    }))
    .toSorted((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id))
}

// The active team sorts first in the switcher, so the callers read it from the
// list rather than fetching it again.
async function requireMembershipTeams() {
  await requireMembership()
  return teams()
}

export async function boardDirectory() {
  const { organizationId } = await requireMembership()
  const entries = await request<
    (ApiBoard & {
      lists: {
        id: string
        title: string
        color: BoardList['color']
        total: number
        completed: number
      }[]
    })[]
  >(directoryPath(organizationId))
  // A directory preview never carries the publication key: the sharing panel
  // is the only place that asks for it.
  return entries.map((entry) => ({
    ...entry,
    publicId: null,
    lists: entry.lists.map((list) => ({ ...list, boardId: entry.id })),
  }))
}

export async function assignedBoards() {
  const { organizationId } = await requireMembership()
  const work = await request<{ boards: { id: string; title: string }[] }>(
    '/api/work?organizationId=' + encodeURIComponent(organizationId),
  )
  return work.boards
}

export async function assignedCards() {
  const { organizationId } = await requireMembership()
  const work = await request<{ cards: Assignment[] }>(
    '/api/work?organizationId=' + encodeURIComponent(organizationId),
  )
  return work.cards
}

export async function assignmentCounts({ data }: { data: string }) {
  const { organizationId } = await requireMembership()
  if (organizationId !== data) return null
  const people = await request<{ id: string; openCards: number }[]>(teamPath(data) + '/members')
  return people.map((person) => ({ id: person.id, total: person.openCards }))
}

export async function openAssignments({
  data,
}: {
  data: { organizationId: string; memberId: string | null }
}) {
  const { organizationId } = await requireMembership()
  if (organizationId !== data.organizationId) return null
  // A card whose assignee left is unassigned by the foreign key, so there is
  // no former-member bucket to fetch.
  if (!data.memberId) return []
  return request<Assignment[]>(
    teamPath(data.organizationId) + '/members/' + data.memberId + '/work',
  )
}

export function boardRoster({ data }: { data: string }) {
  if (!id.safeParse(data).success) return Promise.resolve(null)
  return optional(
    request<(Pick<Account, 'id' | 'name' | 'email' | 'image'> & { role: string })[]>(
      '/api/boards/' + data + '/roster',
    ),
  )
}

export async function pickerBoards({ data }: { data: string }) {
  return optional(request<{ id: string; title: string }[]>(teamPath(data) + '/boards'))
}

export async function boardSnapshot({ data }: { data: string }) {
  if (!id.safeParse(data).success) return null
  const snapshot = await optional(request<ApiSnapshot>('/api/boards/' + data))
  if (snapshot) {
    // The publication key only belongs in the sharing panel, so it is fetched
    // here instead of travelling in every board projection.
    const publicId = snapshot.board.published
      ? ((await optional(request<{ publicKey: string | null }>('/api/boards/' + data + '/sharing')))
          ?.publicKey ?? null)
      : null
    return { ...snapshot, board: { ...snapshot.board, publicId } } as Snapshot
  }
  // A shared link may point into a different team. Reveal only a team the
  // viewer already belongs to. Opening a link never changes the session.
  const switchTo = await optional(
    request<{ id: string; name: string }>('/api/boards/' + data + '/organization'),
  )
  return switchTo && { switchTo }
}
