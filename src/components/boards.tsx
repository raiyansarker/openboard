import { Link, useNavigate, useRouteContext } from '@tanstack/react-router'
import { useIsPresent } from 'motion/react'
import { useEffect, useRef, useState } from 'react'
import { twMerge } from 'tailwind-merge'
import { api, errorText } from '../client/api'
import { authClient } from '../client/auth-client'
import { navigateResults } from '../client/shortcuts'
import { useWorkspace } from '../client/workspace'
import { type Board, listPalette, workflowLists } from '../domain/model'
import { pickerBoards } from '../server/queries'
import { pictureUrl } from './board-design'
import { ArrowLeft, ArrowRight, Check, Folder, Plus, Search, Users } from './icons'
import { useOperation } from './primitives'
import { Switcher } from './switcher'
import { Button, CheckLine, Hint, PanelForm } from './ui'
import { Avatar } from './workspace-menus'

export function NewBoard({
  cancel,
  suggestedName = '',
}: {
  cancel?: () => void
  suggestedName?: string
}) {
  const navigate = useNavigate()
  const { organizationId } = useRouteContext({ from: '__root__' })
  const { data } = authClient.useListOrganizations()
  const team = data?.find((item) => item.id === organizationId)
  const { run, error, busy } = useOperation()
  const [title, setTitle] = useState(suggestedName)
  const [blank, setBlank] = useState(false)
  return (
    <PanelForm
      className="gap-4"
      onSubmit={(e) => {
        e.preventDefault()
        if (!title.trim() || !organizationId) return
        void run(async () => {
          const { board } = await api.create(
            { title, template: blank ? 'blank' : 'kanban' },
            organizationId,
          )
          await navigate({ to: '/b/$boardId', params: { boardId: board.id } })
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
      <div className="space-y-3 rounded-2xl bg-soft p-3">
        <CheckLine checked={!blank} onChange={() => setBlank(!blank)}>
          Start with four workflow lists
        </CheckLine>
        {blank ? (
          <p className="rounded-xl border border-dashed border-ink/20 py-3 text-center text-xs text-muted">
            Start empty and add your own lists.
          </p>
        ) : (
          <div className="grid grid-cols-2 gap-2" aria-hidden="true">
            {workflowLists.map((list) => (
              <div
                key={list.title}
                className="flex items-center gap-2 rounded-[9px] bg-white px-2.5 py-2 text-xs font-medium shadow-card"
              >
                <span
                  className="size-2 rounded-full"
                  style={{ backgroundColor: listPalette[list.color] }}
                />
                {list.title}
              </div>
            ))}
          </div>
        )}
      </div>
      <Hint>
        Everyone in <strong className="wrap-anywhere">{team?.name ?? 'this organization'}</strong>{' '}
        can find and edit the board.
      </Hint>
      {error}
      <div className="flex items-center justify-end gap-2">
        {cancel && (
          <Button variant="secondary" onClick={cancel} disabled={busy}>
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

// Reuse the board's visual identifier in the switcher and the share dialog.
export function BoardMark({ board, className }: { board: Board; className?: string }) {
  return (
    <img
      src={pictureUrl(board)}
      alt=""
      className={twMerge('h-7 w-10 shrink-0 rounded-lg object-cover', className)}
    />
  )
}

export function BoardSwitcher({ open }: { open: boolean }) {
  const { board, show } = useWorkspace()
  return (
    <Switcher
      board
      open={open}
      onChange={(next) => show(next ? { kind: 'boards' } : null)}
      label={`Switch boards, current board: ${board.title}`}
      title={
        <>
          <span className="hidden font-display font-medium text-white/80 sm:inline">OpenBoard</span>
          <span aria-hidden="true" className="hidden text-white/45 sm:inline">
            /
          </span>
          <span className="truncate text-sm font-semibold">{board.title}</span>
        </>
      }
    >
      <OrganizationPicker />
    </Switcher>
  )
}

function OrganizationPicker() {
  const { organizationId } = useRouteContext({ from: '__root__' })
  const { data, error: loadError, refetch } = authClient.useListOrganizations()
  const [selection, setSelection] = useState<string>()
  const selected = selection ?? organizationId
  const [switching, setSwitching] = useState(false)
  const [browsing, setBrowsing] = useState(false)
  const back = useRef<HTMLButtonElement>(null)
  const current = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    if (browsing) current.current?.focus()
  }, [browsing])
  const active = selected === organizationId
  const present = useIsPresent()
  useEffect(() => {
    if (!present) {
      setSelection(undefined)
      setBrowsing(false)
    }
  }, [present])
  const name = data?.find((o) => o.id === selected)?.name
  return (
    <div inert={!present || switching} className="flex min-h-0 flex-col sm:flex-row">
      <div
        className={twMerge(
          'min-h-0 flex-col gap-1 overflow-auto p-2 sm:flex sm:w-44 sm:shrink-0 sm:border-r border-line',
          browsing ? 'flex' : 'hidden',
        )}
      >
        <h2 className="px-2.5 py-2 text-xs font-semibold text-muted">Organizations</h2>
        {loadError && (
          <Button variant="text" onClick={() => void refetch()}>
            Retry
          </Button>
        )}
        {data?.map((org) => (
          <button
            type="button"
            key={org.id}
            ref={selected === org.id ? current : undefined}
            onClick={() => {
              setSelection(org.id)
              setBrowsing(false)
              requestAnimationFrame(() => back.current?.focus({ preventScroll: true }))
            }}
            aria-pressed={selected === org.id}
            className="flex shrink-0 items-center gap-2 rounded-xl p-2 text-[13px] font-medium motion-safe:transition-colors hover:bg-soft aria-pressed:bg-white/12"
          >
            <Avatar
              square
              name={org.name}
              image={org.logo}
              className="size-6 rounded-lg text-xs text-violet-800"
            />
            <span className="truncate max-w-36">{org.name}</span>
            {organizationId === org.id && <Check className="ml-auto text-accent" size={14} />}
          </button>
        ))}
        {selected && (
          <Link
            to="/organizations/$organizationId/settings"
            params={{ organizationId: selected }}
            search={{ section: 'Members' }}
            className="mt-auto flex items-center gap-2 rounded-xl px-2 py-3 text-[13px] font-medium text-muted hover:bg-soft hover:text-ink"
          >
            <Users /> Members
          </Link>
        )}
      </div>
      <div
        className={twMerge(
          'min-h-0 min-w-0 flex-1 flex-col py-1 sm:flex',
          browsing ? 'hidden' : 'flex',
        )}
      >
        <button
          type="button"
          ref={back}
          onClick={() => setBrowsing(true)}
          className="mx-3 flex min-h-10 items-center gap-2 rounded-lg px-2 text-sm font-medium hover:bg-soft sm:hidden"
        >
          <ArrowLeft /> Back to organizations
        </button>
        {active && organizationId ? (
          <BoardPicker name={name} organizationId={organizationId} />
        ) : (
          selected && (
            <OtherBoards key={selected} id={selected} name={name} setSwitching={setSwitching} />
          )
        )}
      </div>
    </div>
  )
}

function OtherBoards({
  id,
  name,
  setSwitching,
}: {
  id: string
  name?: string
  setSwitching: (busy: boolean) => void
}) {
  const { busy, error, run } = useOperation()
  const [query, setQuery] = useState('')
  const [items, setItems] = useState<{ id: string; title: string }[] | null>()
  const [failed, setFailed] = useState(false)
  const [attempt, setAttempt] = useState(0)

  function activate(path: string) {
    setSwitching(true)
    void run(async () => {
      const result = await authClient.organization.setActive({ organizationId: id })
      if (result.error) {
        setItems(undefined)
        setAttempt((attempt) => attempt + 1)
        throw new Error('Couldn’t switch organizations. Check your membership.')
      }
      window.location.assign(path)
    }).finally(() => setSwitching(false))
  }

  useEffect(() => {
    let current = true
    if (attempt) setFailed(false)
    pickerBoards({ data: id })
      .then((rows) => {
        if (current) setItems(rows)
      })
      .catch(() => {
        if (current) setFailed(true)
      })
    return () => {
      current = false
    }
  }, [id, attempt])
  const visible = items?.filter((b) => b.title.toLowerCase().includes(query.trim().toLowerCase()))
  return (
    <fieldset
      disabled={busy}
      onKeyDown={navigateResults}
      className="popup-surface min-w-0 min-h-0 flex flex-col"
    >
      <label className="mx-3 mt-3 flex-row items-center gap-2 rounded-full bg-soft px-3 text-muted focus-within:ring-2 focus-within:ring-accent/25">
        <Search size={17} />
        <input
          type="search"
          aria-label="Find a board"
          placeholder="Find a board"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          className="border-0 bg-transparent px-0 focus:ring-0"
        />
      </label>
      <h2 className="mx-5 mt-4 mb-1 truncate text-xs font-semibold text-muted">{name}</h2>
      <div className="mx-2 mb-2 max-h-[min(45dvh,20rem)] overflow-auto">
        {items === null ? (
          <p role="alert" className="p-3 text-sm text-danger">
            You no longer have access to this organization. Check your membership.
          </p>
        ) : failed ? (
          <Button variant="text" onClick={() => setAttempt(attempt + 1)}>
            Retry loading boards
          </Button>
        ) : visible?.length ? (
          visible.map((b) => (
            <button
              data-result
              type="button"
              key={b.id}
              className="flex w-full items-center gap-3 rounded-xl p-3 text-left text-sm font-semibold hover:bg-soft"
              onClick={() => activate(`/b/${encodeURIComponent(b.id)}`)}
            >
              <Folder />
              <span className="truncate">{b.title}</span>
            </button>
          ))
        ) : (
          <p role="status" className="p-3 text-muted text-[13px]">
            {items ? 'No boards found.' : 'Loading boards…'}
          </p>
        )}
      </div>
      {items && error && <div className="p-3">{error}</div>}
      {items && (
        <button
          type="button"
          className="flex items-center justify-between gap-2 border-t border-line p-4 font-medium hover:bg-soft"
          onClick={() => activate('/')}
        >
          <span className="truncate">Switch to {name}</span>
          <ArrowRight />
        </button>
      )}
    </fieldset>
  )
}

function BoardPicker({ name, organizationId }: { name?: string; organizationId: string }) {
  const present = useIsPresent()
  const { board, show } = useWorkspace()
  const [boards, setBoards] = useState<Board[] | undefined>()
  const [error, setError] = useState('')
  const [query, setQuery] = useState('')
  const [creating, setCreating] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const container = useRef<HTMLFieldSetElement>(null)

  useEffect(() => {
    let active = true
    if (attempt) setError('')
    api
      .boards(organizationId)
      .then((list) => {
        if (active) setBoards(list)
      })
      .catch((error) => {
        if (active) setError(errorText(error))
      })
    return () => {
      active = false
    }
  }, [attempt, organizationId])

  useEffect(() => {
    if (!present) {
      setCreating(false)
      setQuery('')
      return
    }
    // Don't cover the board list with the on-screen keyboard on phones.
    const focus =
      creating || !matchMedia('(pointer: coarse)').matches
        ? '[data-focus]'
        : '[aria-current="page"]'
    container.current?.querySelector<HTMLElement>(focus)?.focus({ preventScroll: true })
  }, [creating, present])

  const matches = [board, ...(boards ?? []).filter((item) => item.id !== board.id)].filter(
    (entry) => entry.title.toLowerCase().includes(query.toLowerCase().trim()),
  )

  return (
    <fieldset
      ref={container}
      inert={!present}
      aria-hidden={!present}
      onKeyDown={creating ? undefined : navigateResults}
      className="popup-surface flex min-h-0 min-w-0 flex-col"
    >
      {creating ? (
        <div className="overflow-y-auto p-5">
          <div className="mb-4 flex items-center gap-2">
            <Button
              variant="icon"
              className="-ml-1.5"
              aria-label="Back to boards"
              onClick={() => setCreating(false)}
            >
              <ArrowLeft size={17} />
            </Button>
            <h2 className="font-display text-lg font-bold tracking-tight truncate">
              New board{name && ` in ${name}`}
            </h2>
          </div>
          <NewBoard
            suggestedName={matches.length ? '' : query.trim()}
            cancel={() => setCreating(false)}
          />
        </div>
      ) : (
        <>
          <label className="mx-3 mt-3 flex-row items-center gap-2 rounded-full bg-soft px-3 text-muted focus-within:ring-2 focus-within:ring-accent/25">
            <Search size={17} />
            <input
              data-focus
              type="search"
              className="border-0 bg-transparent px-0 focus:ring-0"
              placeholder="Find a board"
              aria-label="Find a board"
              value={query}
              maxLength={100}
              onChange={(e) => setQuery(e.target.value)}
            />
          </label>
          <h2 className="mx-5 mt-4 mb-1 truncate text-xs font-semibold text-muted">
            {name ?? 'Boards'}
          </h2>
          <div className="mx-2 mb-2 max-h-[min(45dvh,20rem)] space-y-0.5 overflow-y-auto overscroll-contain [scrollbar-width:thin]">
            {matches.map((entry) => (
              <Link
                data-result
                key={entry.id}
                to="/b/$boardId"
                params={{ boardId: entry.id }}
                aria-current={entry.id === board.id ? 'page' : undefined}
                className="flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-sm font-semibold hover:bg-soft focus-visible:-outline-offset-2 aria-[current=page]:bg-white/10"
                onClick={() => show(null)}
              >
                <BoardMark board={entry} />
                <span className="min-w-0 flex-1 wrap-anywhere">{entry.title}</span>
                {entry.id === board.id && (
                  <Check className="text-accent" strokeWidth={1.75} size={17} />
                )}
              </Link>
            ))}
            {error ? (
              <p className="px-3 py-2 text-[13px] text-danger" role="alert">
                {error}{' '}
                <Button variant="text" onClick={() => setAttempt(attempt + 1)}>
                  Retry
                </Button>
              </p>
            ) : !boards ? (
              <p className="px-3 py-2 text-[13px] text-muted" role="status">
                Loading boards…
              </p>
            ) : (
              matches.length === 0 && (
                <p className="px-3 py-2 text-[13px] text-muted" role="status">
                  No boards found.
                </p>
              )
            )}
          </div>
          <div className="border-t border-line/80 p-2">
            <button
              type="button"
              className="flex min-h-11 w-full items-center gap-3 rounded-xl px-3 text-sm font-semibold hover:bg-soft"
              onClick={() => setCreating(true)}
            >
              <span className="grid h-7 w-10 place-items-center rounded-lg border border-dashed border-stone-300 text-muted">
                <Plus size={16} />
              </span>
              Create board
            </button>
          </div>
        </>
      )}
    </fieldset>
  )
}
