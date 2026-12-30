import { id } from '../domain/commands'
import { boardName, type Board, type BoardList, type Card } from '../domain/model'
import { api, directoryPath } from './api'
import { getMembers, getOrganizations, getSession, teamPath, type Member } from './auth-client'
import { optional, request } from './http'

export const loginOptions = () => request<('google' | 'github')[]>('/api/auth/providers')

export async function accessState() {
  const account = typeof window === 'undefined' ? null : await getSession()
  const active = account && (await getOrganizations()).find((team) => team.active)
  if (!active || !account) {
    return {
      state: account ? 'onboarding' : 'guest',
      organizationId: null,
      viewer: null,
      navigation: null,
    }
  }
  return {
    state: 'member',
    navigation: {
      account: account.user,
      organization: { name: active.name, logo: active.logo },
    },
    organizationId: active.id,
    viewer: { id: active.memberId, name: boardName(account.user.name), role: active.role },
  }
}

export async function organizationDirectory() {
  return (await getOrganizations()).toSorted((a, b) => Number(b.active) - Number(a.active))
}

type Preview = Board & {
  lists: (Pick<BoardList, 'id' | 'title' | 'color'> & { total: number; completed: number })[]
}
type BoardSummary = Pick<Board, 'id' | 'title'>
type Assignment = Pick<Card, 'id' | 'title' | 'dueDate' | 'completed' | 'version' | 'boardId'> & {
  board: string
  list: string
  color: BoardList['color']
}
export const boardDirectory = (organizationId: string) =>
  request<Preview[]>(directoryPath(organizationId))
export const pickerBoards = ({ data }: { data: string }) =>
  optional(request<BoardSummary[]>(teamPath(data) + '/boards'))

export async function boardSnapshot({ data }: { data: string }) {
  if (!id.safeParse(data).success) return null
  const snapshot = await optional(api.read(data))
  if (snapshot) return snapshot
  const switchTo = await optional(
    request<{ id: string; name: string }>('/api/boards/' + data + '/organization'),
  )
  return switchTo && { switchTo }
}

export function boardRoster({ data }: { data: string }) {
  return optional(
    request<Pick<Member, 'id' | 'name' | 'image' | 'email' | 'role'>[]>(
      '/api/boards/' + data + '/roster',
    ),
  )
}

export const assignedWork = (organizationId: string) =>
  request<{ cards: Assignment[]; boards: BoardSummary[] }>(
    '/api/work?organizationId=' + encodeURIComponent(organizationId),
  )

export async function assignmentCounts({ data }: { data: string }) {
  return (await getMembers(data)).map((person) => ({ id: person.id, total: person.openCards }))
}

export function openAssignments({
  data,
}: {
  data: { organizationId: string; memberId: string | null }
}) {
  if (!data.memberId) return Promise.resolve([])
  return request<Assignment[]>(
    teamPath(data.organizationId) + '/members/' + data.memberId + '/work',
  )
}
