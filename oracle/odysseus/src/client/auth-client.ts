import { useCallback, useEffect, useState } from 'react'
import type { Role } from '../domain/permissions'
import { ApiError, apiUrl, request, singleFlight } from './http'

export type User = { id: string; name: string; email: string; image: string | null }
export type Organization = {
  id: string
  memberId: string
  name: string
  active: boolean
  role: Role
  slug: string
  logo: string | null
  members: number
  boards: number
  can: Record<
    | 'rename'
    | 'createBoard'
    | 'inviteMember'
    | 'inviteAdmin'
    | 'viewInvitations'
    | 'revokeInvitation',
    boolean
  >
}
export type Member = {
  id: string
  userId: string
  role: Role
  openCards: number
  name: string
  email: string
  image: string | null
  can: Record<'setMember' | 'setAdmin' | 'setOwner' | 'remove', boolean> & { leave?: boolean }
}
type Invitation = {
  id: string
  status: 'pending'
  inviterEmail: string
  email: string
  role: Role
  expiresAt: string
  inviterName: string
  organizationName: string
}
type Team = { organizationId: string }
type Offer = { invitationId: string }
export const teamPath = (id: string) => '/api/organizations/' + encodeURIComponent(id)
export const getSession = singleFlight(async () => {
  try {
    return { user: await request<User>('/api/session') }
  } catch (error) {
    if (error instanceof ApiError && error.status === 401) return null
    throw error
  }
})
export const getOrganizations = singleFlight(() => request<Organization[]>('/api/organizations'))
const invitations = async () =>
  (await request<Invitation[]>('/api/invitations')).map((row) => ({
    ...row,
    status: 'pending' as const,
  }))
export const getMembers = (id: string) => request<Member[]>(teamPath(id) + '/members')

async function result<T>(call: () => Promise<T>) {
  try {
    return { data: await call(), error: null } as const
  } catch (error) {
    return {
      data: null,
      error:
        error instanceof ApiError ? error : new ApiError(0, 'Couldn’t reach OpenBoard. Try again.'),
    } as const
  }
}

function useResource<T>(read: () => Promise<T>) {
  const [attempt, retry] = useState(0)
  const [state, set] = useState<{ data: T | null; isPending: boolean; error: ApiError | null }>({
    data: null,
    isPending: true,
    error: null,
  })
  const refetch = useCallback(() => retry((n) => n + 1), [])
  useEffect(() => {
    let active = true
    window.addEventListener('openboard:account', refetch)
    window.addEventListener('focus', refetch)
    void result(read).then((response) => {
      if (active) set({ ...response, isPending: false })
    })
    return () => {
      active = false
      window.removeEventListener('openboard:account', refetch)
      window.removeEventListener('focus', refetch)
    }
  }, [read, attempt, refetch])
  return { ...state, refetch }
}

function change(path: string, body?: object, method: 'POST' | 'PATCH' | 'DELETE' = 'POST') {
  return result(async () => {
    await request(path, body, method)
    window.dispatchEvent(new Event('openboard:account'))
  })
}

export const authClient = {
  useSession: () => useResource(getSession),
  useListOrganizations: () => useResource(getOrganizations),
  signIn: {
    social: ({
      provider,
      callbackURL,
    }: {
      provider: 'google' | 'github'
      callbackURL: string
      newUserCallbackURL?: string
      errorCallbackURL?: string
    }) =>
      result(async () => {
        window.location.assign(
          apiUrl('/api/auth/' + provider + '/redirect?next=' + encodeURIComponent(callbackURL)),
        )
      }),
  },
  signOut: () => change('/api/logout'),
  updateUser: (data: Pick<User, 'name' | 'image'>) => change('/api/session', data, 'PATCH'),
  // Components read the viewer's own row through userId, so only that row is
  // given one: the roster deliberately never exposes anyone else's account id.
  $Infer: {} as { Session: { user: User } },
  organization: {
    listMembers: ({
      query: { organizationId },
    }: {
      query: { organizationId: string; limit?: number; offset?: number; sortBy?: string }
    }) =>
      result(async () => {
        const [people, teams, me] = await Promise.all([
          getMembers(organizationId),
          getOrganizations(),
          getSession(),
        ])
        const self = teams.find((team) => team.id === organizationId)?.memberId
        // The roster also counts the work a departure left behind, under a row
        // with no id. That row feeds the card counts, not the people list.
        const members = people
          .filter((person) => person.id)
          .map((person) => ({
            id: person.id,
            userId: person.id === self && me ? me.user.id : '',
            role: person.role,
            user: { name: person.name, email: person.email, image: person.image },
          }))
        return { members, total: members.length }
      }),
    getActiveMemberRole: ({ query: { organizationId } }: { query: { organizationId: string } }) =>
      result(async () => {
        const team = (await getOrganizations()).find((entry) => entry.id === organizationId)
        if (!team) throw new ApiError(404, 'Organization unavailable.')
        return { role: team.role }
      }),
    create: (data: Pick<Organization, 'name' | 'slug'>) => change('/api/organizations', data),
    setActive: ({ organizationId }: Team) => change(teamPath(organizationId) + '/activate'),
    update: ({
      organizationId,
      data,
    }: Team & { data: Pick<Organization, 'name' | 'slug' | 'logo'> }) =>
      change(teamPath(organizationId), data, 'PATCH'),
    leave: ({ organizationId }: Team) => change(teamPath(organizationId) + '/leave'),
    removeMember: ({
      organizationId,
      memberId,
      memberIdOrEmail,
    }: Team & { memberId?: string; memberIdOrEmail?: string }) =>
      change(
        teamPath(organizationId) + '/members/' + (memberId ?? memberIdOrEmail),
        undefined,
        'DELETE',
      ),
    updateMemberRole: ({
      organizationId,
      memberId,
      memberIdOrEmail,
      role,
    }: Team & { memberId?: string; memberIdOrEmail?: string; role: Role }) =>
      change(
        teamPath(organizationId) + '/members/' + (memberId ?? memberIdOrEmail),
        { role },
        'PATCH',
      ),
    listUserInvitations: () => result(invitations),
    getInvitation: ({ query: { id } }: { query: { id: string } }) =>
      result(async () => {
        const invitation = (await invitations()).find((entry) => entry.id === id)
        if (!invitation) throw new ApiError(404, 'Invitation unavailable.')
        return invitation
      }),
    acceptInvitation: ({ invitationId }: Offer) =>
      change('/api/invitations/' + encodeURIComponent(invitationId) + '/accept'),
    rejectInvitation: ({ invitationId }: Offer) =>
      change('/api/invitations/' + encodeURIComponent(invitationId) + '/decline'),
    listInvitations: ({ query: { organizationId } }: { query: Team }) =>
      result(() => request<Invitation[]>(teamPath(organizationId) + '/invitations')),
    inviteMember: ({
      organizationId,
      email,
      role,
      resend,
    }: Team & { email: string; role: 'member' | 'admin'; resend?: boolean }) =>
      change(teamPath(organizationId) + '/invitations', { email, role, resend }),
    cancelInvitation: async ({ organizationId, invitationId }: Partial<Team> & Offer) => {
      const team = organizationId ?? (await getOrganizations()).find((entry) => entry.active)?.id
      if (!team) return result(async () => Promise.reject(new ApiError(0, 'Choose a team first.')))
      return change(teamPath(team) + '/invitations/' + invitationId, undefined, 'DELETE')
    },
  },
}
