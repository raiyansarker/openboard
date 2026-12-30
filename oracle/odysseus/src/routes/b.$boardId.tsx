import { createFileRoute, Link } from '@tanstack/react-router'
import { api, ApiError, organizationsQuery } from '../api'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { BoardTitle, Canvas } from '../board/canvas'
import { ArrowLeft } from '../board/icons'
import { Presence } from '../presence'
import { useBoardLive } from '../use-board-live'

export const Route = createFileRoute('/b/$boardId')({
  component: BoardRoute,
  validateSearch: (search: Record<string, unknown>): { card?: string } =>
    typeof search.card === 'string' && /^[0-7][0-9a-hjkmnp-tv-z]{25}$/i.test(search.card)
      ? { card: search.card.toLowerCase() }
      : {},
})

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
  const { card } = Route.useSearch()
  const navigate = Route.useNavigate()
  const { board, view, submit, people, status } = useBoardLive(id)
  return (
    <main className="board-screen">
      <Link className="board-back" to="/">
        <ArrowLeft size={15} /> All boards
      </Link>
      {board.error instanceof ApiError && board.error.status === 404 ? (
        <BoardLink id={id} retry={() => void board.refetch()} />
      ) : (
        board.error && (
          <p role="alert">
            {view ? 'Couldn’t refresh. Showing the last saved board.' : board.error.message}{' '}
            <button onClick={() => board.refetch()}>Retry</button>
          </p>
        )
      )}
      {board.isPending && <p role="status">Opening board…</p>}
      {view && (
        <>
          <div className="toolbar">
            <BoardTitle title={view.board.title} submit={submit} />
            <Presence people={people} status={status} self={view.access.id} />
          </div>
          <Canvas
            view={view}
            submit={submit}
            editing={card}
            select={(id) =>
              void navigate({ search: { card: id }, replace: true, resetScroll: false })
            }
          />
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
