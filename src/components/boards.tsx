import { Link, useNavigate } from '@tanstack/react-router'
import { AnimatePresence, motion, useReducedMotion } from 'motion/react'
import { type KeyboardEvent, useEffect, useId, useRef, useState } from 'react'
import { twMerge } from 'tailwind-merge'
import { api, errorText } from '../client/api'
import { useWorkspace } from '../client/workspace'
import { type Board, covers } from '../domain/model'
import { ArrowLeft, Check, Plus, Search } from './icons'
import { useOperation } from './primitives'
import { Button, CenterPage, CheckLine, Hint, PanelForm } from './ui'

export function Welcome() {
  return (
    <CenterPage>
      <div className="w-full max-w-md rounded-3xl border border-line bg-white p-7 text-left shadow-float [&>img]:mb-4 [&>h1]:font-display [&>h1]:text-2xl [&>h1]:font-bold [&>h1]:tracking-tight [&>p]:mt-1 [&>p]:mb-6 [&>p]:text-muted">
        <img width="44" height="44" src="/favicon.svg" alt="" />
        <h1>OpenBoard</h1>
        <p>Create your first shared board.</p>
        <NewBoard />
      </div>
    </CenterPage>
  )
}

function NewBoard({ cancel, suggestedName = '' }: { cancel?: () => void; suggestedName?: string }) {
  const navigate = useNavigate()
  const { run, error, busy } = useOperation()
  const [title, setTitle] = useState(suggestedName)
  const [blank, setBlank] = useState(false)
  return (
    <PanelForm
      className="gap-4"
      onSubmit={(e) => {
        e.preventDefault()
        if (!title.trim()) return
        void run(async () => {
          const { board } = await api.create({ title, template: blank ? 'blank' : 'kanban' })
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
      <CheckLine checked={!blank} onChange={() => setBlank(!blank)}>
        Start with four workflow lists
      </CheckLine>
      <Hint>Anyone who uses this OpenBoard workspace can find and edit the board.</Hint>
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
export function BoardMark({ id, className }: { id: string; className?: string }) {
  const cover = covers[Number.parseInt(id.slice(-4), 16) % covers.length]
  return (
    <img
      src={`/covers/${cover}.svg`}
      alt=""
      className={twMerge('h-7 w-10 shrink-0 rounded-lg object-cover', className)}
    />
  )
}

export function BoardSwitcher({ open }: { open: boolean }) {
  const { board, show } = useWorkspace()
  const trigger = useRef<HTMLButtonElement>(null)
  const anchor = useRef<HTMLDivElement>(null)
  const id = useId()
  const reduced = useReducedMotion()

  useEffect(() => {
    if (!open) return
    function dismissOutside(event: Event) {
      const target = event.target
      if (
        !(target instanceof Element) ||
        anchor.current?.contains(target) ||
        target.closest('[data-board-toggle]')
      )
        return
      show(null)
    }
    function closeOnEscape(event: globalThis.KeyboardEvent) {
      if (event.key !== 'Escape' || event.defaultPrevented) return
      event.preventDefault()
      show(null)
      trigger.current?.focus({ preventScroll: true })
    }
    document.addEventListener('pointerdown', dismissOutside)
    document.addEventListener('focusin', dismissOutside)
    document.addEventListener('keydown', closeOnEscape)
    return () => {
      document.removeEventListener('pointerdown', dismissOutside)
      document.removeEventListener('focusin', dismissOutside)
      document.removeEventListener('keydown', closeOnEscape)
    }
  }, [open, show])

  // Warm the directory while the menu is closed, so even the first open has no loading state.
  useEffect(() => {
    if (boardDirectory) return
    api
      .boards()
      .then((list) => {
        boardDirectory = list
      })
      .catch(() => {})
  }, [])

  return (
    <div className="relative z-30 col-start-2 min-w-0 justify-self-center" ref={anchor}>
      <h1>
        <button
          type="button"
          ref={trigger}
          className="group flex h-10 max-w-[min(60vw,calc(100vw-8rem))] items-center gap-2.5 rounded-full bg-charcoal px-4 text-[13px] tracking-tight text-white shadow-float hover:bg-ink aria-expanded:bg-ink sm:max-w-[min(52vw,620px)]"
          onClick={() => show(open ? null : { kind: 'boards' })}
          aria-label={`Switch boards, current board: ${board.title}`}
          aria-expanded={open}
          aria-controls={open ? id : undefined}
        >
          <span className="hidden font-display font-medium text-white/80 sm:inline">OpenBoard</span>
          <span aria-hidden="true" className="hidden text-white/45 sm:inline">
            /
          </span>
          <span className="truncate text-sm font-semibold">{board.title}</span>
          <svg
            xmlns="http://www.w3.org/2000/svg"
            fill="none"
            viewBox="0 0 24 24"
            strokeWidth="1.5"
            stroke="currentColor"
            className="-mx-0.5 size-4 text-white/80 group-aria-expanded:text-white"
            aria-hidden="true"
          >
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              d="M8.25 15 12 18.75 15.75 15m-7.5-6L12 5.25 15.75 9"
            />
          </svg>
        </button>
      </h1>
      <AnimatePresence>
        {open && (
          <motion.nav
            id={id}
            aria-label="All boards"
            initial={{ opacity: 0, y: -4 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -4, transition: { duration: reduced ? 0 : 0.12 } }}
            transition={{ duration: reduced ? 0 : 0.18, ease: [0.22, 0.72, 0.18, 1] }}
            className="absolute top-full left-1/2 mt-2 flex max-h-[calc(100dvh-5rem)] w-[min(23rem,calc(100vw-1.5rem))] -translate-x-1/2 flex-col overflow-y-auto overscroll-contain rounded-[20px] border border-line/80 bg-white shadow-panel"
          >
            <BoardPicker />
          </motion.nav>
        )}
      </AnimatePresence>
    </div>
  )
}

// The picker unmounts whenever the menu closes. Keeping the last result here means
// a reopen paints the list immediately instead of flashing "Loading boards…".
let boardDirectory: Board[] | undefined

function BoardPicker() {
  const { board, show } = useWorkspace()
  const [boards, setBoards] = useState<Board[] | undefined>(boardDirectory)
  const [error, setError] = useState('')
  const [query, setQuery] = useState('')
  const [creating, setCreating] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const container = useRef<HTMLFieldSetElement>(null)

  useEffect(() => {
    let active = true
    if (attempt) setError('')
    api
      .boards()
      .then((list) => {
        boardDirectory = list
        if (active) setBoards(list)
      })
      .catch((error) => {
        if (active) setError(errorText(error))
      })
    return () => {
      active = false
    }
  }, [attempt])

  useEffect(() => {
    // Don't cover the board list with the on-screen keyboard on phones.
    const focus =
      creating || !matchMedia('(pointer: coarse)').matches
        ? '[data-focus]'
        : '[aria-current="page"]'
    container.current?.querySelector<HTMLElement>(focus)?.focus({ preventScroll: true })
  }, [creating])

  const matches = [board, ...(boards ?? []).filter((item) => item.id !== board.id)].filter(
    (entry) => entry.title.toLowerCase().includes(query.toLowerCase().trim()),
  )

  function navigate(event: KeyboardEvent<HTMLFieldSetElement>) {
    if (event.nativeEvent.isComposing || creating) return
    const options = Array.from(
      event.currentTarget.querySelectorAll<HTMLElement>('input, a, button'),
    )
    const current = options.indexOf(event.target as HTMLElement)
    if (event.key === 'Enter' && current === 0 && matches.length) {
      event.preventDefault()
      event.currentTarget.querySelector('a')?.click()
    }
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return
    event.preventDefault()
    const step = event.key === 'ArrowDown' ? 1 : -1
    options[(current + step + options.length) % options.length]?.focus()
  }

  return (
    <fieldset ref={container} onKeyDown={navigate} className="flex min-h-0 min-w-0 flex-col">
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
            <h2 className="font-display text-lg font-bold tracking-tight">New board</h2>
          </div>
          <NewBoard
            suggestedName={matches.length ? '' : query.trim()}
            cancel={() => setCreating(false)}
          />
        </div>
      ) : (
        <>
          <label className="mx-3 mt-3 flex-row items-center gap-2 rounded-xl bg-soft px-3 text-muted focus-within:ring-2 focus-within:ring-accent/25">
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
          <h2 className="mx-5 mt-4 mb-1 text-xs font-semibold text-muted">All boards</h2>
          <div className="mx-2 mb-2 max-h-[min(45dvh,20rem)] space-y-0.5 overflow-y-auto overscroll-contain [scrollbar-width:thin]">
            {matches.map((entry) => (
              <Link
                key={entry.id}
                to="/b/$boardId"
                params={{ boardId: entry.id }}
                aria-current={entry.id === board.id ? 'page' : undefined}
                className="flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-sm font-semibold hover:bg-soft focus-visible:-outline-offset-2 aria-[current=page]:bg-accent/[0.07]"
                onClick={() => show(null)}
              >
                <BoardMark id={entry.id} />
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
