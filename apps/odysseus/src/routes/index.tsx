import { useBoardLive } from '../use-board-live'
import { createFileRoute } from '@tanstack/react-router'
import { useEffect, useState, type FormEvent } from 'react'
import { api, type Board, type Snapshot, Unauthorized } from '../api'

export const Route = createFileRoute('/')({ component: Workspace })

type Organization = {
  id: string
  name: string
  active: boolean
  role: 'member' | 'admin' | 'owner'
}

function Workspace() {
  const [organizations, setOrganizations] = useState<Organization[]>([])
  const active = organizations.find((team) => team.active)
  const [providers, setProviders] = useState<string[]>([])
  const [name, setName] = useState('')
  const [boards, setBoards] = useState<Board[] | null>()
  const [view, setView] = useState<Snapshot>()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  useBoardLive(view?.board.id, setView)

  async function run(action: () => Promise<void>) {
    setBusy(true)
    setError('')
    try {
      await action()
    } catch (cause) {
      if (cause instanceof Unauthorized) {
        setBoards(null)
        setView(undefined)
        setName('')
      } else setError(cause instanceof Error ? cause.message : 'Could not reach OpenBoard.')
    } finally {
      setBusy(false)
    }
  }

  async function directory() {
    const teams = await api<Organization[]>('organizations')
    const next = teams.some((team) => team.active) ? await api<Board[]>('boards') : []
    setOrganizations(teams)
    setBoards(next)
    setView(undefined)
  }

  async function initialize() {
    setProviders(await api<string[]>('auth/providers'))
    const issue = new URLSearchParams(location.search).get('login')
    if (issue) {
      history.replaceState(history.state, '', '/')
      setBoards(null)
      setError(
        issue === 'unverified'
          ? 'Verify your email with your provider first.'
          : issue === 'existing'
            ? 'Sign in with the provider you used originally.'
            : 'Sign-in failed. Please try again.',
      )
      return
    }
    const session = await api<{ name: string }>('session')
    setName(session.name)
    await api('csrf-cookie')
    await directory()
  }

  useEffect(() => {
    void run(initialize)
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
        {name && <span>{name}</span>}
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
                setName('')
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
          <button onClick={() => run(initialize)}>Retry</button>
        ) : (
          'Loading…'
        )
      ) : boards === null ? (
        <section className="login">
          <h1>Sign in</h1>
          {providers.map((provider) => (
            <a key={provider} href={'/api/auth/' + provider + '/redirect'}>
              Continue with {provider === 'github' ? 'GitHub' : 'Google'}
            </a>
          ))}
          {!providers.length && <p>Sign-in is unavailable. No provider is configured.</p>}
        </section>
      ) : !view ? (
        <>
          <h1>{active?.name ?? 'Create your first organization'}</h1>
          {organizations.length > 1 && (
            <select
              aria-label="Active organization"
              disabled={busy}
              value={active?.id ?? ''}
              onChange={(event) => {
                const id = event.target.value
                void run(async () => {
                  await api('organizations/' + id + '/activate', {})
                  await directory()
                })
              }}
            >
              {!active && (
                <option value="" disabled>
                  Select an organization
                </option>
              )}
              {organizations.map((team) => (
                <option key={team.id} value={team.id}>
                  {team.name}
                </option>
              ))}
            </select>
          )}
          <details key={active?.id ?? 'new'} open={!active}>
            <summary>Organization settings</summary>
            {active && active.role !== 'member' && (
              <form
                onSubmit={submit(async (data) => {
                  await api('organizations/' + active.id, Object.fromEntries(data), 'PATCH')
                  await directory()
                })}
              >
                <input
                  key={active.name}
                  name="name"
                  aria-label="Organization name"
                  defaultValue={active.name}
                  required
                  maxLength={100}
                />
                <button disabled={busy}>Rename</button>
              </form>
            )}
            <form
              onSubmit={submit(async (data) => {
                await api('organizations', Object.fromEntries(data))
                await directory()
              })}
            >
              <input
                name="name"
                aria-label="New organization name"
                placeholder="Organization name"
                required
                maxLength={100}
              />
              <button disabled={busy}>Create organization</button>
            </form>
          </details>
          {active && (
            <>
              <h2>Your boards</h2>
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
                    onClick={() =>
                      run(async () => setView(await api<Snapshot>('boards/' + board.id)))
                    }
                  >
                    {board.title}
                  </button>
                ))}
              </div>
            </>
          )}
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
                    const next = await api<Snapshot>(path)
                    setView((current) =>
                      current?.board.id === next.board.id &&
                      current.board.revision < next.board.revision
                        ? next
                        : current,
                    )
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
