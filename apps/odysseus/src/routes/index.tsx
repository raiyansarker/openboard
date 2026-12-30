import { createFileRoute } from '@tanstack/react-router'
import { useEffect, useState, type FormEvent } from 'react'
import { api, type Board, type Snapshot, Unauthorized } from '../api'

export const Route = createFileRoute('/')({ component: Workspace })

function Workspace() {
  const [boards, setBoards] = useState<Board[] | null>()
  const [view, setView] = useState<Snapshot>()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  async function run(action: () => Promise<void>) {
    setBusy(true)
    setError('')
    try {
      await action()
    } catch (cause) {
      if (cause instanceof Unauthorized) {
        setBoards(null)
        setView(undefined)
      } else setError(cause instanceof Error ? cause.message : 'Could not reach OpenBoard.')
    } finally {
      setBusy(false)
    }
  }

  async function directory() {
    setBoards(await api<Board[]>('boards'))
    setView(undefined)
  }

  useEffect(() => {
    void run(directory)
  }, [])

  function submit(action: (data: FormData) => Promise<void>) {
    return (event: FormEvent<HTMLFormElement>) => {
      event.preventDefault()
      const form = event.currentTarget
      void run(async () => {
        await action(new FormData(form))
        form.reset()
      })
    }
  }

  return (
    <main>
      <header>
        <strong>OpenBoard</strong>
        {view && (
          <button onClick={() => run(directory)} disabled={busy}>
            All boards
          </button>
        )}
        {boards && (
          <button
            disabled={busy}
            onClick={() =>
              run(async () => {
                await api('logout', {})
                setView(undefined)
                setBoards(null)
              })
            }
          >
            Sign out
          </button>
        )}
      </header>
      {error && <p role="alert">{error}</p>}
      {boards === undefined ? (
        error ? (
          <button onClick={() => run(directory)}>Retry</button>
        ) : (
          'Loading…'
        )
      ) : boards === null ? (
        <section className="login">
          <h1>Sign in</h1>
          <form
            onSubmit={submit(async (data) => {
              await api('csrf-cookie')
              await api('login', Object.fromEntries(data))
              await directory()
            })}
          >
            <input
              name="email"
              type="email"
              autoComplete="email"
              aria-label="Email"
              placeholder="Email"
              required
            />
            <input
              name="password"
              type="password"
              autoComplete="current-password"
              aria-label="Password"
              placeholder="Password"
              required
            />
            <button disabled={busy}>Sign in</button>
          </form>
        </section>
      ) : !view ? (
        <>
          <h1>Your boards</h1>
          <form
            onSubmit={submit(async (data) =>
              setView(await api<Snapshot>('boards', Object.fromEntries(data))),
            )}
          >
            <input
              name="title"
              aria-label="Board name"
              placeholder="Board name"
              required
              maxLength={100}
            />
            <button disabled={busy}>Create board</button>
          </form>
          <div className="grid">
            {boards.map((board) => (
              <button
                key={board.id}
                disabled={busy}
                onClick={() => run(async () => setView(await api<Snapshot>('boards/' + board.id)))}
              >
                {board.title}
              </button>
            ))}
          </div>
        </>
      ) : (
        <>
          <h1>{view.board.title}</h1>
          <div className="grid">
            {view.lists.map((list) => (
              <section key={list.id}>
                <h2>{list.title}</h2>
                {view.cards
                  .filter((card) => card.listId === list.id)
                  .map((card) => (
                    <article key={card.id}>{card.title}</article>
                  ))}
                <form
                  onSubmit={submit(async (data) => {
                    const path = 'boards/' + view.board.id
                    await api(path, {
                      type: 'card.create',
                      listId: list.id,
                      title: data.get('title'),
                    })
                    setView(await api<Snapshot>(path))
                  })}
                >
                  <input
                    required
                    maxLength={240}
                    name="title"
                    aria-label={'Card title in ' + list.title}
                    placeholder="Card title"
                  />
                  <button disabled={busy}>Add card</button>
                </form>
              </section>
            ))}
          </div>
        </>
      )}
    </main>
  )
}
