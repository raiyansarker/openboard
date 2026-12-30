import { createFileRoute, Link, useNavigate } from '@tanstack/react-router'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect } from 'react'
import {
  api,
  ApiError,
  directoryPath,
  directoryQuery,
  organizationsQuery,
  type Snapshot,
} from '../api'

import { InvitationInbox } from '../invitations'

export const Route = createFileRoute('/')({ component: Directory })

function Directory() {
  const navigate = useNavigate()
  const cache = useQueryClient()
  const teams = useQuery({ ...organizationsQuery, staleTime: 0 })
  const active = teams.data?.find((team) => team.active)
  const boards = useQuery(directoryQuery(active?.id ?? ''))
  const organization = useMutation({
    mutationFn: (action: { name: string } | { id: string } | { id: string; name: string }) => {
      if (!('id' in action)) return api('organizations', action)
      const path = 'organizations/' + action.id
      return 'name' in action
        ? api(path, { name: action.name }, 'PATCH')
        : api(path + '/activate', {})
    },
    onSuccess: () => cache.invalidateQueries({ queryKey: organizationsQuery.queryKey }),
  })
  const board = useMutation({
    mutationFn: (form: { organizationId: string; title: string; template: string }) =>
      api<Snapshot>(directoryPath(form.organizationId), {
        title: form.title,
        template: form.template,
      }),
    onSuccess: async (snapshot) => {
      void cache.invalidateQueries({ queryKey: ['boards'] })
      await navigate({ to: '/b/$boardId', params: { boardId: snapshot.board.id } })
    },
  })
  const directoryError = boards.error ?? board.error
  useEffect(() => {
    if (directoryError instanceof ApiError && [404, 409].includes(directoryError.status)) {
      void cache.invalidateQueries({ queryKey: organizationsQuery.queryKey })
    }
  }, [cache, directoryError])
  const busy = organization.isPending || board.isPending
  return (
    <main className="directory">
      <InvitationInbox />
      {teams.isPending && <p role="status">Fetching organizations…</p>}
      {teams.error && (
        <p role="alert">
          {teams.error.message} <button onClick={() => teams.refetch()}>Retry</button>
        </p>
      )}
      {teams.data && (
        <>
          <div className="toolbar">
            <h1>{active?.name ?? 'Create your first organization'}</h1>
            {active && (
              <Link
                className="nav-button"
                to="/organizations/$organizationId"
                params={{ organizationId: active.id }}
              >
                People
              </Link>
            )}
            {teams.data.length > 1 && (
              <select
                aria-label="Active organization"
                disabled={busy}
                value={active?.id ?? ''}
                onChange={(event) => organization.mutate({ id: event.target.value })}
              >
                {!active && (
                  <option value="" disabled>
                    Select an organization
                  </option>
                )}
                {teams.data.map((team) => (
                  <option key={team.id} value={team.id}>
                    {team.name}
                  </option>
                ))}
              </select>
            )}
          </div>
          <details key={active?.id ?? 'new'} open={!active}>
            <summary>Organization settings</summary>
            {active?.can.rename && (
              <form
                onSubmit={(event) => {
                  event.preventDefault()
                  organization.mutate({
                    id: active.id,
                    name: String(new FormData(event.currentTarget).get('name')),
                  })
                }}
              >
                <input
                  key={active.name}
                  name="name"
                  defaultValue={active.name}
                  required
                  maxLength={100}
                  aria-label="Organization name"
                />
                <button disabled={busy}>Rename</button>
              </form>
            )}
            <form
              onSubmit={(event) => {
                event.preventDefault()
                organization.mutate({ name: String(new FormData(event.currentTarget).get('name')) })
              }}
            >
              <input
                name="name"
                placeholder="Organization name"
                required
                maxLength={100}
                aria-label="New organization name"
              />
              <button disabled={busy}>Create organization</button>
            </form>
          </details>
          {organization.error && <p role="alert">{organization.error.message}</p>}
          {active && (
            <>
              <h2>Your boards</h2>
              {active.can.createBoard && (
                <form
                  className="create-board"
                  key={active.id}
                  onSubmit={(event) => {
                    event.preventDefault()
                    const form = new FormData(event.currentTarget)
                    board.mutate({
                      organizationId: active.id,
                      title: String(form.get('title')),
                      template: String(form.get('template')),
                    })
                  }}
                >
                  <input
                    name="title"
                    required
                    maxLength={100}
                    placeholder="Board name"
                    aria-label="Board name"
                  />
                  <select name="template" aria-label="Board template" disabled={busy}>
                    <option value="kanban">Kanban</option>
                    <option value="blank">Blank</option>
                  </select>
                  <button disabled={busy}>Create board</button>
                </form>
              )}
              {board.error && <p role="alert">{board.error.message}</p>}
              {boards.isPending && <p role="status">Fetching boards…</p>}
              {boards.error && (
                <p role="alert">
                  {boards.error.message} <button onClick={() => boards.refetch()}>Retry</button>
                </p>
              )}
              <div className="grid">
                {boards.data?.map((item) => (
                  <Link
                    key={item.id}
                    className="board-tile"
                    to="/b/$boardId"
                    params={{ boardId: item.id }}
                  >
                    {item.title}
                  </Link>
                ))}
              </div>
            </>
          )}
        </>
      )}
    </main>
  )
}
