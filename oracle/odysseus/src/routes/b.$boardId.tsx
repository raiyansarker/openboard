import { createFileRoute, Link } from '@tanstack/react-router'
import { api, ApiError, organizationsQuery } from '../api'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Presence } from '../presence'
import { useBoardLive } from '../use-board-live'

export const Route = createFileRoute('/b/$boardId')({ component: BoardRoute })

function BoardRoute() {
  const { boardId } = Route.useParams()
  const id = boardId.toLowerCase()
  if (!/^[0-7][0-9a-hjkmnp-tv-z]{25}$/.test(id)) {
    return (
      <main>
        <Link to="/">All boards</Link>
        <h1>Invalid board link</h1>
      </main>
    )
  }
  return <Board key={id} id={id} />
}

function Board({ id }: { id: string }) {
  const { board, submit, people, status, access } = useBoardLive(id)
  const view = board.error ? undefined : board.data
  const card = useMutation({
    mutationFn: (input: { listId: string; title: string }) =>
      submit({ type: 'card.create', ...input }),
  })
  return (
    <main>
      <Link to="/">All boards</Link>
      {board.error instanceof ApiError && board.error.status === 404 ? (
        <BoardLink id={id} retry={() => void board.refetch()} />
      ) : (
        board.error && (
          <p role="alert">
            {board.error.message} <button onClick={() => board.refetch()}>Retry</button>
          </p>
        )
      )}
      {board.isPending && <p role="status">Opening board…</p>}
      {view && (
        <>
          <div className="toolbar">
            <h1>{view.board.title}</h1>
            <Presence people={people} status={status} self={access?.memberId} />
          </div>
          {card.error && <p role="alert">{card.error.message}</p>}
          <div className="grid">
            {view.lists.map((list) => (
              <section key={list.id}>
                <h2>{list.title}</h2>
                {view.cards
                  .filter((item) => item.listId === list.id)
                  .map((item) => (
                    <article key={item.id}>{item.title}</article>
                  ))}
                <form
                  onSubmit={(event) => {
                    event.preventDefault()
                    const form = event.currentTarget
                    card.mutate(
                      { listId: list.id, title: String(new FormData(form).get('title')) },
                      { onSuccess: () => form.reset() },
                    )
                  }}
                >
                  <input
                    disabled={card.isPending}
                    name="title"
                    required
                    maxLength={240}
                    placeholder="Card title"
                    aria-label={'Card title in ' + list.title}
                  />
                  <button disabled={card.isPending}>Add card</button>
                </form>
              </section>
            ))}
          </div>
        </>
      )}
    </main>
  )
}

function BoardLink({ id, retry }: { id: string; retry: () => void }) {
  const cache = useQueryClient()
  const team = useQuery({
    queryKey: ['board-team', id],
    queryFn: () =>
      api<{ id: string; name: string }>('boards/' + encodeURIComponent(id) + '/organization'),
    gcTime: 0,
  })
  const change = useMutation({
    mutationFn: (organizationId: string) =>
      api('organizations/' + organizationId + '/activate', {}),
    onSuccess: async () => {
      await cache.invalidateQueries({ queryKey: organizationsQuery.queryKey })
      retry()
    },
  })
  if (team.isPending) return <p role="status">Checking access…</p>
  if (team.error)
    return (
      <p role="alert">
        {team.error instanceof ApiError && team.error.status === 404
          ? 'This board is unavailable for your account.'
          : team.error.message}{' '}
        <button onClick={retry}>Retry</button>
      </p>
    )
  return (
    <section>
      <h1>Switch to {team.data.name}?</h1>
      <p>Opening this board changes the active organization in your other tabs.</p>
      <button
        className="primary"
        disabled={change.isPending}
        onClick={() => change.mutate(team.data.id)}
      >
        Switch and open board
      </button>
      {change.error && <p role="alert">{change.error.message}</p>}
    </section>
  )
}
