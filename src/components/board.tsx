import { Link } from '@tanstack/react-router'
import { useCallback, useEffect, useRef, useState } from 'react'
import { twMerge } from 'tailwind-merge'
import type { PhotoFiles } from '../client/api'
import { type BoardTarget, focusItem } from '../client/board-navigation'
import { localProfile, useBoard } from '../client/use-board'
import { BoardContext, noFilter, type Panel, useWorkspace } from '../client/workspace'
import type { Command } from '../domain/commands'
import { listPalette, type Participant, type Snapshot } from '../domain/model'
import { BoardSwitcher } from './boards'
import { Columns } from './columns'
import {
  Close,
  Filter,
  HelpIcon,
  Home,
  LinkIcon,
  ListPlus,
  MenuIcon,
  PlusSquare,
  Search,
  Sliders,
} from './icons'
import { Panels } from './panels'
import { paletteInk } from './primitives'
import { buttonStyle, CenterPage } from './ui'

export function BoardPage({ initial }: { initial: Snapshot }) {
  const live = useBoard(initial)
  const [panel, show] = useState<Panel | null>(null)
  const [filter, setFilter] = useState(noFilter)
  const [reveal, setReveal] = useState<BoardTarget>()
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
      const target = event.target
      if (
        panel ||
        event.defaultPrevented ||
        event.isComposing ||
        event.altKey ||
        !(target instanceof HTMLElement) ||
        target.isContentEditable ||
        target.closest('input, textarea, select, [role="menu"], [role="dialog"]') ||
        document.querySelector('main[data-dragging=true]')
      )
        return
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault()
        show({ kind: 'search' })
      }
      if (event.metaKey || event.ctrlKey) return
      if (event.key.startsWith('Arrow') && (target === document.body || target.matches('main'))) {
        const first = live.lists[0]
        if (first) {
          event.preventDefault()
          focusItem({ type: 'list', id: first.id })
        }
        return
      }
      if (event.key === '?') show({ kind: 'help' })
      if (event.key === 'n') {
        event.preventDefault()
        const add = target
          .closest('[data-list-id]')
          ?.querySelector<HTMLButtonElement>('[data-new-card]')
        if (add) add.click()
        else show({ kind: 'new-card' })
      }
      if (event.key === 'b') show({ kind: 'boards' })
    }
    window.addEventListener('keydown', shortcuts)
    return () => window.removeEventListener('keydown', shortcuts)
  }, [panel, live.lists])

  async function submit(command: Command, files?: PhotoFiles) {
    const event = await live.submit(command, files)
    const { change } = event
    // Only follow local actions. A collaborator moving a card should never
    // interrupt someone who is reading a different part of the board.
    if (
      change.kind === 'card.put' &&
      ((command.type === 'card.create' && panel?.kind === 'new-card') ||
        (command.type === 'card.move' && panel?.kind === 'move'))
    ) {
      setReveal({ type: 'card', id: change.card.id })
    }
    if (change.kind === 'list.put' && command.type === 'list.create')
      setReveal({ type: 'list', id: change.list.id })
    return event
  }

  useEffect(() => {
    if (!reveal || panel) return
    const frame = requestAnimationFrame(() => {
      focusItem(
        reveal,
        matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth',
      )
      setReveal(undefined)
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
        <Toolbar boardsOpen={panel?.kind === 'boards'} />
        <Columns />
        {panel && panel.kind !== 'boards' && <Panels panel={panel} key={panel.kind} />}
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

function Toolbar({ boardsOpen }: { boardsOpen: boolean }) {
  const { status, people, show, filter, setFilter } = useWorkspace()
  const [mobileOpen, setMobileOpen] = useState(false)
  const filtering = filter.done !== 'all' || !!filter.label || filter.dated
  const actions = [
    { label: 'All boards', Icon: Home, panel: 'boards' },
    { label: 'Search cards', Icon: Search, panel: 'search' },
    { label: 'Filter cards', Icon: Filter, panel: 'filter' },
    { label: 'New card', Icon: PlusSquare, panel: 'new-card', divider: true },
    { label: 'New list', Icon: ListPlus, panel: 'list' },
    { label: 'Board settings', Icon: Sliders, panel: 'settings' },
    { label: 'Help & shortcuts', Icon: HelpIcon, panel: 'help', divider: true },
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
          {mobileOpen ? <Close /> : <MenuIcon />}
        </button>
        <BoardSwitcher open={boardsOpen} />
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
            {status === 'live' ? (
              <People people={people} />
            ) : status === 'connecting' ? (
              'Connecting'
            ) : (
              'Reconnecting'
            )}
          </span>
          <button
            type="button"
            className="flex h-9 items-center justify-center gap-1.5 rounded-full bg-charcoal px-3.5 text-[13px] font-semibold text-white shadow-float hover:bg-ink"
            onClick={() => show({ kind: 'share' })}
            aria-label="Share board"
          >
            <LinkIcon size={17} />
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
        <img alt="OpenBoard" src="/mark.svg" width="24" height="22" className="my-1.5 shrink-0" />
        <div className="my-1.5 h-px w-7 shrink-0 bg-white/15" />
        {actions.map(({ label, Icon, panel, ...item }) => (
          <div key={label} className="flex flex-col items-center gap-1">
            {'divider' in item && <div className="my-1.5 h-px w-7 shrink-0 bg-white/15" />}
            <button
              type="button"
              aria-label={label}
              className="group relative grid size-10 place-items-center rounded-xl text-stone-300 md:size-9 hover:bg-white/15 hover:text-white focus-visible:bg-white/15 data-[active=true]:bg-white/15 data-[active=true]:text-white"
              data-active={(panel === 'filter' && filtering) || (panel === 'boards' && boardsOpen)}
              data-board-toggle={panel === 'boards' || undefined}
              aria-expanded={panel === 'boards' ? boardsOpen : undefined}
              onClick={() => {
                setMobileOpen(false)
                show(panel === 'boards' && boardsOpen ? null : { kind: panel })
              }}
            >
              <Icon size={18} />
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
            <Filter size={15} />{' '}
            {[
              filter.done === 'all' ? '' : filter.done === 'done' ? 'Complete' : 'Incomplete',
              filter.label,
              filter.dated && 'Has a due date',
            ]
              .filter(Boolean)
              .join(' · ')}
          </button>
          <button type="button" onClick={() => setFilter(noFilter)} aria-label="Clear filters">
            <Close size={15} />
          </button>
        </div>
      )}
    </>
  )
}

function initials(name: string) {
  return name
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? '')
    .join('')
}

// Presence shows people, not sockets: one avatar per person, initials as the
// image because there are no accounts or uploaded portraits yet. The readable
// count lives in an sr-only line; the stack itself is decorative.
function People({ people }: { people: Participant[] }) {
  const self = localProfile().id
  const shown = people.slice(0, 4)
  const names = shown.map((person) => (person.id === self ? `${person.name} (you)` : person.name))
  const count = `${people.length} ${people.length === 1 ? 'person' : 'people'} online`
  return (
    <>
      <span className="sr-only">{names.length ? `${count}: ${names.join(', ')}` : count}</span>
      <span aria-hidden="true" className="flex items-center -space-x-1.5">
        {shown.map((person) => (
          <span
            key={person.id}
            title={person.id === self ? `${person.name} (you)` : person.name}
            className="grid size-6 place-items-center rounded-full text-[10px] font-semibold ring-2 ring-white"
            style={{ backgroundColor: listPalette[person.color], color: paletteInk(person.color) }}
          >
            {initials(person.name)}
          </span>
        ))}
        {people.length > shown.length && (
          <span className="grid size-6 place-items-center rounded-full bg-soft text-[10px] font-semibold text-muted ring-2 ring-white">
            +{people.length - shown.length}
          </span>
        )}
      </span>
    </>
  )
}
