import { Link } from '@tanstack/react-router'
import {
  ChevronDown,
  CircleHelp,
  House,
  Link2,
  ListFilter,
  ListPlus,
  Menu,
  Search,
  Settings2,
  SquarePlus,
  X,
} from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { twMerge } from 'tailwind-merge'
import { useBoard } from '../client/use-board'
import { BoardContext, noFilter, type Panel, useWorkspace } from '../client/workspace'
import type { Command } from '../domain/commands'
import type { Snapshot } from '../domain/model'
import { Columns } from './columns'
import { Panels } from './panels'
import { buttonStyle, CenterPage } from './ui'

export function BoardPage({ initial }: { initial: Snapshot }) {
  const live = useBoard(initial)
  const [panel, show] = useState<Panel | null>(null)
  const [filter, setFilter] = useState(noFilter)
  const [reveal, setReveal] = useState('')
  const [notice, setNotice] = useState('')
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  const notify = useCallback((message: string) => {
    clearTimeout(timer.current)
    setNotice(message)
    timer.current = setTimeout(() => setNotice(''), 4000)
  }, [])
  useEffect(() => () => clearTimeout(timer.current), [])

  useEffect(() => {
    function shortcuts(event: KeyboardEvent) {
      if (
        panel ||
        event.defaultPrevented ||
        event.altKey ||
        event.target instanceof HTMLInputElement ||
        event.target instanceof HTMLTextAreaElement ||
        event.target instanceof HTMLSelectElement
      )
        return
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault()
        show({ kind: 'search' })
      }
      if (event.metaKey || event.ctrlKey) return
      if (event.key === '?') show({ kind: 'help' })
      if (event.key === 'n') show({ kind: 'new-card' })
      if (event.key === 'b') show({ kind: 'boards' })
    }
    window.addEventListener('keydown', shortcuts)
    return () => window.removeEventListener('keydown', shortcuts)
  }, [panel])

  async function submit(command: Command) {
    const event = await live.submit(command)
    const { change } = event
    // Only follow local actions. A collaborator moving a card should never
    // interrupt someone who is reading a different part of the board.
    if (
      change.kind === 'card.put' &&
      (command.type === 'card.create' || (command.type === 'card.move' && panel?.kind === 'move'))
    ) {
      setReveal(`[data-card-id="${change.card.id}"]`)
    }
    if (
      change.kind === 'list.put' &&
      (command.type === 'list.create' || command.type === 'list.move')
    ) {
      setReveal(`[data-list-id="${change.list.id}"]`)
    }
    return event
  }

  useEffect(() => {
    if (!reveal || panel) return
    const frame = requestAnimationFrame(() => {
      document.querySelector(reveal)?.scrollIntoView({
        behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth',
        block: 'nearest',
        inline: 'nearest',
      })
      setReveal('')
    })
    return () => cancelAnimationFrame(frame)
  }, [reveal, panel])

  if (live.status === 'deleted')
    return (
      <CenterPage>
        <h1>This board was deleted</h1>
        <Link to="/" className={buttonStyle()} reloadDocument>
          Go to OpenBoard
        </Link>
      </CenterPage>
    )

  return (
    <BoardContext value={{ ...live, submit, show, notify, filter, setFilter }}>
      <div className="isolate flex h-dvh flex-col overflow-hidden">
        <Toolbar />
        <Columns />
        {panel && <Panels panel={panel} key={panel.kind} />}
        <div
          role="status"
          className={twMerge(
            'pointer-events-none fixed bottom-6 left-1/2 z-50 w-max max-w-[92vw] -translate-x-1/2 translate-y-3 rounded-2xl bg-charcoal px-4 py-3 text-white opacity-0 shadow-float transition-all',
            notice && 'translate-y-0 opacity-100',
          )}
        >
          {notice}
        </div>
      </div>
    </BoardContext>
  )
}

function Toolbar() {
  const { board, status, online, show, filter, setFilter } = useWorkspace()
  const [mobileOpen, setMobileOpen] = useState(false)
  const filtering = filter.done !== 'all' || !!filter.label || filter.dated
  const actions = [
    { label: 'All boards', Icon: House, panel: 'boards' },
    { label: 'Search cards', Icon: Search, panel: 'search' },
    { label: 'Filter cards', Icon: ListFilter, panel: 'filter' },
    { label: 'New card', Icon: SquarePlus, panel: 'new-card', divider: true },
    { label: 'New list', Icon: ListPlus, panel: 'list' },
    { label: 'Board settings', Icon: Settings2, panel: 'settings' },
    { label: 'Help & shortcuts', Icon: CircleHelp, panel: 'help', divider: true },
  ] as const
  return (
    <>
      <header className="grid h-16 shrink-0 grid-cols-[1fr_auto_1fr] items-center px-3.5 md:h-19 md:px-5">
        <button
          type="button"
          aria-label="Board tools"
          aria-expanded={mobileOpen}
          className="grid size-10 place-items-center rounded-full bg-charcoal text-white shadow-float md:hidden"
          onClick={() => setMobileOpen(!mobileOpen)}
        >
          {mobileOpen ? <X /> : <Menu />}
        </button>
        <h1 className="col-start-2 min-w-0">
          <button
            type="button"
            className="flex h-9.5 max-w-[60vw] items-center gap-2.5 rounded-full bg-charcoal px-4 text-[13px] tracking-tight text-white shadow-float hover:bg-ink sm:max-w-[min(52vw,620px)]"
            onClick={() => show({ kind: 'boards' })}
            aria-label={`Switch boards, current board: ${board.title}`}
          >
            <span className="hidden font-display font-medium text-white/85 sm:inline">
              OpenBoard
            </span>
            <span aria-hidden="true" className="hidden text-white/50 sm:inline">
              /
            </span>
            <span className="truncate font-semibold">{board.title}</span>
            <ChevronDown className="text-white/80" size={16} />
          </button>
        </h1>
        <div className="flex items-center gap-4 justify-self-end">
          <span
            role="status"
            className="hidden items-center gap-2 text-xs font-medium text-stone-600 lg:flex"
            data-status={status}
          >
            <i
              className={twMerge(
                'size-2 rounded-full bg-amber-500',
                status === 'live' && 'bg-[#479e75] ring-3 ring-emerald-700/10',
              )}
            />
            {status === 'live'
              ? `${online || 1} online`
              : status === 'connecting'
                ? 'Connecting'
                : 'Reconnecting'}
          </span>
          <button
            type="button"
            className="flex h-9 items-center justify-center gap-1.5 rounded-full border border-line bg-white px-3 text-[13px] font-semibold shadow-xs hover:border-stone-400"
            onClick={() => show({ kind: 'share' })}
            aria-label="Share board"
          >
            <Link2 size={17} />
            <span className="hidden sm:inline">Share</span>
          </button>
        </div>
      </header>
      {mobileOpen && (
        <button
          type="button"
          className="fixed inset-0 z-10 bg-ink/10 md:hidden"
          aria-label="Close tools"
          onClick={() => setMobileOpen(false)}
        />
      )}
      <nav
        aria-label="Board actions"
        className={twMerge(
          'fixed top-1/2 left-3.5 z-20 hidden max-h-[94dvh] w-13 -translate-y-1/2 flex-col items-center gap-0.5 rounded-[19px] bg-charcoal py-2 md:w-12 text-white shadow-float md:flex max-[480px]:left-3 [@media(max-height:470px)]:overflow-y-auto',
          mobileOpen && 'flex',
        )}
      >
        <img alt="OpenBoard" src="/mark.svg" width="36" height="36" />
        <div className="my-1.5 h-px w-7 shrink-0 bg-white/15" />
        {actions.map(({ label, Icon, panel, ...item }) => (
          <div key={label} className="flex flex-col items-center gap-1">
            {'divider' in item && <div className="my-1.5 h-px w-7 shrink-0 bg-white/15" />}
            <button
              type="button"
              aria-label={label}
              className="group relative grid size-10 place-items-center rounded-xl text-stone-300 md:size-9 hover:bg-white/15 hover:text-white focus-visible:bg-white/15 data-[active=true]:bg-white/15 data-[active=true]:text-white"
              data-active={panel === 'filter' && filtering}
              onClick={() => {
                setMobileOpen(false)
                show({ kind: panel })
              }}
            >
              <Icon size={18} strokeWidth={1.8} />
              <span className="pointer-events-none absolute left-14 w-max rounded-lg bg-ink px-2.5 py-1.5 text-[13px] font-medium text-white opacity-0 transition-opacity group-hover:opacity-100 group-hover:delay-300 group-focus-visible:opacity-100">
                {label}
              </span>
            </button>
          </div>
        ))}
      </nav>
      {filtering && (
        <div className="mx-auto mb-4 flex max-w-[90vw] items-center rounded-full bg-violet-100 p-1 text-[13px] font-semibold text-accent [&_button]:flex [&_button]:items-center [&_button]:gap-2 [&_button]:rounded-full [&_button]:px-2 [&_button]:py-1 hover:[&_button]:bg-violet-200">
          <button type="button" onClick={() => show({ kind: 'filter' })}>
            <ListFilter size={15} />{' '}
            {[
              filter.done === 'all' ? '' : filter.done === 'done' ? 'Complete' : 'Incomplete',
              filter.label,
              filter.dated && 'Has a due date',
            ]
              .filter(Boolean)
              .join(' · ')}
          </button>
          <button type="button" onClick={() => setFilter(noFilter)} aria-label="Clear filters">
            <X size={15} />
          </button>
        </div>
      )}
    </>
  )
}
