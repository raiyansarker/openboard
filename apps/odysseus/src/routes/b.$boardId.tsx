import { createFileRoute, Link } from '@tanstack/react-router'
import { useEffect, useState } from 'react'
import { useMutation } from '@tanstack/react-query'
import { api, type Snapshot } from '../api'
import { useBoardLive } from '../use-board-live'

export const Route = createFileRoute('/b/$boardId')({ component: BoardRoute })

function BoardRoute() {
  const { boardId } = Route.useParams()
  return <Board key={boardId} id={boardId} />
}

function Board({ id }: { id: string }) {
  const [view, setView] = useState<Snapshot>()
  const [error, setError] = useState('')
  const path = 'boards/' + encodeURIComponent(id)
  useEffect(() => {
    let current = true
    api<Snapshot>(path)
      .then((data) => {
        if (current) setView(data)
      })
      .catch((error) => {
        if (current) setError(error.message)
      })
    return () => {
      current = false
    }
  }, [path])
  useBoardLive(view?.board.id, setView)
  const card = useMutation({
    mutationFn: async (input: { listId: string; title: string }) => {
      await api(path, { type: 'card.create', ...input })
      const next = await api<Snapshot>(path)
      setView((current) =>
        current && current.board.revision < next.board.revision ? next : current,
      )
    },
  })
  return (
    <main>
      <Link to="/">All boards</Link>
      {error && <p role="alert">{error}</p>}
      {!view && !error && <p role="status">Opening board…</p>}
      {view && (
        <>
          <h1>{view.board.title}</h1>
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
