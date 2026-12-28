import { Link, useNavigate } from '@tanstack/react-router'
import { Check, Columns3, Plus, Search } from 'lucide-react'
import { useEffect, useState } from 'react'
import { api, errorText } from '../client/api'
import { useWorkspace } from '../client/workspace'
import type { Board } from '../domain/model'
import { Modal, useOperation } from './primitives'
import { Button, CenterPage, CheckLine, Hint, PanelForm } from './ui'

export function Welcome() {
  return (
    <CenterPage>
      <div className="w-full max-w-md rounded-3xl border border-line bg-white p-7 text-left shadow-float [&>img]:mb-4 [&>h1]:font-display [&>h1]:text-2xl [&>h1]:font-bold [&>h1]:tracking-tight [&>p]:mt-1 [&>p]:mb-6 [&>p]:text-muted">
        <img width="44" height="44" src="/mark.svg" alt="" />
        <h1>OpenBoard</h1>
        <p>Create your first shared board.</p>
        <NewBoard />
      </div>
    </CenterPage>
  )
}

export function NewBoard({ cancel }: { cancel?: () => void }) {
  const navigate = useNavigate()
  const { run, error, busy } = useOperation()
  const [title, setTitle] = useState('')
  const [blank, setBlank] = useState(false)
  return (
    <PanelForm
      onSubmit={(e) => {
        e.preventDefault()
        void run(async () => {
          const { board } = await api.create({ title, template: blank ? 'blank' : 'kanban' })
          await navigate({ to: '/b/$boardId', params: { boardId: board.id } })
          cancel?.()
        })
      }}
    >
      <label>
        Board name
        <input
          data-focus
          required
          maxLength={100}
          placeholder="e.g. Summer campaign"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
        />
      </label>
      <CheckLine checked={!blank} onChange={() => setBlank(!blank)}>
        Start with four workflow lists
      </CheckLine>
      <Hint>Anyone with access to OpenBoard can find and edit this board.</Hint>
      {error}
      <div className="ml-auto flex items-center justify-end gap-2">
        {cancel && (
          <Button variant="secondary" onClick={cancel}>
            Cancel
          </Button>
        )}
        <Button type="submit" disabled={!title.trim() || busy}>
          <Plus size={16} /> {busy ? 'Creating…' : 'Create board'}
        </Button>
      </div>
    </PanelForm>
  )
}

export function BoardPicker() {
  const { board, show } = useWorkspace()
  const [boards, setBoards] = useState<Board[]>()
  const [error, setError] = useState('')
  const [query, setQuery] = useState('')
  useEffect(() => {
    let active = true
    api
      .boards()
      .then((list) => {
        if (active) setBoards(list)
      })
      .catch((error) => {
        if (active) setError(errorText(error))
      })
    return () => {
      active = false
    }
  }, [])
  const matches = boards?.filter((entry) =>
    entry.title.toLowerCase().includes(query.toLowerCase().trim()),
  )
  return (
    <Modal title="All boards" onDismiss={() => show(null)}>
      <div className="flex flex-col gap-5">
        <label className="relative [&>svg]:absolute [&>svg]:top-3 [&>svg]:left-3 [&>svg]:text-muted [&>input]:pl-10">
          <Search size={17} />
          <input
            data-focus
            type="search"
            placeholder="Find a board"
            aria-label="Find a board"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </label>
        <div className="flex max-h-[50dvh] flex-col gap-1 overflow-y-auto overscroll-contain">
          {error && (
            <p className="text-sm text-danger" role="alert">
              {error}
            </p>
          )}
          {!error && !matches && <p>Loading boards…</p>}
          {matches?.length === 0 && <p>No boards found.</p>}
          {matches?.map((entry) => (
            <Link
              key={entry.id}
              to="/b/$boardId"
              className="flex w-full items-center gap-3 rounded-xl px-3 py-3 text-left font-medium hover:bg-soft focus-visible:-outline-offset-2 [&>span]:flex-1 [&>span]:wrap-anywhere [&>small]:max-w-1/3 [&>small]:truncate [&>small]:text-muted"
              params={{ boardId: entry.id }}
              onClick={() => show(null)}
            >
              <Columns3 size={18} />
              <span>{entry.title}</span>
              {entry.id === board.id && <Check size={16} />}
            </Link>
          ))}
        </div>
        <Button onClick={() => show({ kind: 'new-board' })}>
          <Plus size={17} /> Create board
        </Button>
      </div>
    </Modal>
  )
}
