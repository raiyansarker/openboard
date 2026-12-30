import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { createFileRoute, Link, useNavigate } from '@tanstack/react-router'
import { useState } from 'react'
import { api, organizationsQuery, type Organization, type Role } from '../api'
import { Avatar } from '../avatar'
import { Confirm } from '../confirm'
import { ManageInvitations } from '../manage-invitations'

export const Route = createFileRoute('/organizations/$organizationId')({
  component: OrganizationPage,
})

function OrganizationPage() {
  const { organizationId } = Route.useParams()
  const teams = useQuery({ ...organizationsQuery, staleTime: 0 })
  const team = teams.data?.find((item) => item.id === organizationId.toLowerCase())
  return (
    <main className="directory">
      <Link to="/">All boards</Link>
      {teams.isPending ? (
        <p role="status">Fetching organization…</p>
      ) : teams.error ? (
        <p role="alert">
          {teams.error.message} <button onClick={() => teams.refetch()}>Retry</button>
        </p>
      ) : team ? (
        <People key={team.memberId} team={team} />
      ) : (
        <p role="alert">Organization unavailable for this account.</p>
      )}
    </main>
  )
}

type Person = { id: string; name: string; email: string; role: Role }
type Action = { person: Person; next: Role | 'remove' | 'leave' }
const roles = { member: 'Member', admin: 'Admin', owner: 'Owner' }
const roleHelp = {
  member: 'Members can edit every board. This change revokes their pending invitations.',
  admin: 'Admins can invite people, manage non-owners and delete boards.',
  owner: 'Owners can grant ownership and remove other owners, including you.',
}

function People({ team }: { team: Organization }) {
  const cache = useQueryClient()
  const navigate = useNavigate()
  const [search, setSearch] = useState('')
  const [action, setAction] = useState<Action>()
  const path = 'organizations/' + team.id
  const queryKey = ['members', team.id]
  const roster = useQuery({
    queryKey,
    queryFn: () => api<Person[]>(path + '/members'),
    staleTime: 0,
  })
  const owners = roster.data?.filter((person) => person.role === 'owner').length
  const filtered = roster.data?.filter((person) =>
    (person.name + ' ' + person.email).toLowerCase().includes(search.trim().toLowerCase()),
  )
  const change = useMutation({
    mutationFn: ({ person, next }: Action) => {
      if (next === 'leave') return api(path + '/leave', {})
      const member = path + '/members/' + person.id
      return next === 'remove'
        ? api(member, undefined, 'DELETE')
        : api(member, { role: next }, 'PATCH')
    },
    onSuccess: async (_, { next }) => {
      setAction(undefined)
      if (next === 'leave') {
        await cache.invalidateQueries({ queryKey: organizationsQuery.queryKey })
        cache.removeQueries({ queryKey: ['boards', team.id] })
        await navigate({ to: '/', replace: true })
        return
      }
      await Promise.all([
        cache.invalidateQueries({ queryKey }),
        cache.invalidateQueries({ queryKey: ['offers', team.id] }),
      ])
    },
  })
  function ask(person: Person, next: Action['next']) {
    change.reset()
    setAction({ person, next })
  }

  return (
    <>
      <h1>{team.name}</h1>
      {team.role !== 'member' && <ManageInvitations team={team} />}
      <section aria-labelledby="members">
        <div className="toolbar">
          <h2 id="members">
            Members {roster.data && <span className="count">{roster.data.length}</span>}
          </h2>
          <input
            type="search"
            placeholder="Find by name or email"
            aria-label="Find members"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
        </div>
        {roster.isPending ? (
          <p role="status">Loading members…</p>
        ) : roster.error ? (
          <p role="alert">
            {roster.error.message} <button onClick={() => roster.refetch()}>Retry</button>
          </p>
        ) : (
          <ul className="people">
            {filtered?.map((person) => {
              const self = team.memberId === person.id
              const canManage =
                !self &&
                team.role !== 'member' &&
                (person.role !== 'owner' || team.role === 'owner')
              const canLeave = person.role !== 'owner' || (owners ?? 0) > 1
              return (
                <li key={person.id}>
                  <Avatar id={person.id} name={person.name} />
                  <div className="person">
                    <b>{person.name}</b>
                    {self && <span className="subtle"> (you)</span>}
                    <div className="subtle">{person.email}</div>
                  </div>
                  <div className="row-actions">
                    {canManage ? (
                      <>
                        <select
                          value={person.role}
                          aria-label={'Role for ' + person.email}
                          disabled={change.isPending}
                          onChange={(event) => ask(person, event.target.value as Role)}
                        >
                          <option value="member">Member</option>
                          <option value="admin">Admin</option>
                          {team.role === 'owner' && <option value="owner">Owner</option>}
                        </select>
                        <button
                          className="quiet remove"
                          aria-label={'Remove ' + person.email}
                          onClick={() => ask(person, 'remove')}
                        >
                          Remove
                        </button>
                      </>
                    ) : (
                      <>
                        <span className="role">{roles[person.role]}</span>
                        {self && canLeave && (
                          <button className="quiet remove" onClick={() => ask(person, 'leave')}>
                            Leave
                          </button>
                        )}
                      </>
                    )}
                  </div>
                </li>
              )
            })}
            {!filtered?.length && <li>No matching members.</li>}
          </ul>
        )}
        {team.role === 'owner' && owners === 1 && (
          <p className="subtle">
            You’re the only owner. Make another member an owner before leaving.
          </p>
        )}
      </section>
      {action && (
        <Confirm
          title={
            action.next === 'leave'
              ? 'Leave ' + team.name + '?'
              : action.next === 'remove'
                ? 'Remove ' + action.person.name + '?'
                : 'Change role for ' + action.person.name + '?'
          }
          action={
            action.next === 'leave'
              ? 'Leave organization'
              : action.next === 'remove'
                ? 'Remove member'
                : 'Change role'
          }
          busy={change.isPending}
          error={change.error}
          danger={action.next === 'remove' || action.next === 'leave'}
          onCancel={() => setAction(undefined)}
          onConfirm={() => change.mutate(action)}
        >
          {action.next === 'leave' ? (
            <p>
              You’ll lose access to this organization’s boards. You’ll need another invitation to
              rejoin.
            </p>
          ) : action.next === 'remove' ? (
            <p>
              {action.person.email} will lose access to every board in {team.name}.
            </p>
          ) : (
            <p>
              {roles[action.person.role]} → <b>{roles[action.next]}</b>. {roleHelp[action.next]}
            </p>
          )}
        </Confirm>
      )}
    </>
  )
}
