import { createFileRoute, Link } from '@tanstack/react-router'
import { useMutation } from '@tanstack/react-query'
import { Presence } from '../presence'
import { useBoardLive } from '../use-board-live'

export const Route = createFileRoute('/b/$boardId')({ component: BoardRoute })

function BoardRoute() {
  const { boardId } = Route.useParams()
  return <Board key={boardId} id={boardId} />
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
      {board.error && (
        <p role="alert">
          {board.error.message} <button onClick={() => board.refetch()}>Retry</button>
        </p>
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
