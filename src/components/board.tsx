import { useHotkeys } from '@tanstack/react-hotkeys'
import { Link, useHydrated, useNavigate, useRouteContext } from '@tanstack/react-router'
import { motion } from 'motion/react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { twMerge } from 'tailwind-merge'
import type { PhotoFiles } from '../client/api'
import { type BoardTarget, focusItem } from '../client/board-navigation'
import { useToday } from '../client/dates'
import { useSingleKeys } from '../client/shortcuts'
import { useBoard } from '../client/use-board'
import { BoardContext, noFilter, type Panel, useWorkspace } from '../client/workspace'
import type { Command } from '../domain/commands'
import {
  avatarColors,
  initials,
  type ListColor,
  listPalette,
  type Participant,
  type Snapshot,
} from '../domain/model'
import { BoardUnavailable } from './board-access'
import { boardSurface, pictureUrl } from './board-design'
import { BoardSwitcher } from './boards'
import { Columns } from './columns'
import {
  Close,
  Filter,
  Folder,
  HelpIcon,
  LinkIcon,
  ListPlus,
  PlusSquare,
  Search,
  Sliders,
} from './icons'
import { Panels } from './panels'
import { RailTip, railItem, ToolRail } from './tool-rail'

export function BoardPage({ initial, linkedCard }: { initial: Snapshot; linkedCard?: string }) {
  const { viewer } = useRouteContext({ from: '__root__' })
  const navigate = useNavigate({ from: '/b/$boardId' })
  const live = useBoard(initial)
  const today = useToday()
  const shortcuts = useSingleKeys()
  useEffect(() => {
    document.title = `${live.board.title} · OpenBoard`
  }, [live.board.title])
  const [panel, setPanel] = useState<Panel | null>(null)
  useEffect(() => {
    if (linkedCard) setPanel({ kind: 'card', id: linkedCard })
  }, [linkedCard])
  const [filter, setFilter] = useState(noFilter)
  const [reveal, setReveal] = useState<BoardTarget>()
  const [notice, setNotice] = useState('')
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  const show = useCallback(
    (next: Panel | null) => {
      setNotice('')
      if (next?.kind === 'card') setReveal(undefined)
      setPanel(next)
      // Consume a shared card link once. Closing it should return focus to
      // that card and a later reload should open the board normally.
      if (linkedCard && (next?.kind !== 'card' || next.id !== linkedCard)) {
        if (!next) setReveal({ type: 'card', id: linkedCard })
        void navigate({ to: '.', search: {}, replace: true, resetScroll: false })
      }
    },
    [navigate, linkedCard],
  )
  const notify = useCallback((message: string) => {
    clearTimeout(timer.current)
    setNotice(message)
    timer.current = setTimeout(() => setNotice(''), 4000)
  }, [])
  useEffect(() => () => clearTimeout(timer.current), [])

  useHotkeys(
    [
      {
        hotkey: { default: 'Control+K', alternates: ['Meta+K'] },
        callback: () => show({ kind: 'search' }),
      },
      { hotkey: '?', callback: () => show({ kind: 'help' }) },
      { hotkey: 'B', callback: () => show({ kind: 'boards' }) },
      {
        hotkey: 'N',
        callback: (event) => {
          const add =
            event.target instanceof Element
              ? event.target
                  .closest('[data-list-id]')
                  ?.querySelector<HTMLButtonElement>('[data-new-card]')
              : null
          if (add) add.click()
          else show({ kind: 'new-card' })
        },
        options: { requireReset: true },
      },
      {
        hotkey: { default: 'ArrowDown', alternates: ['ArrowUp', 'ArrowLeft', 'ArrowRight'] },
        callback: (event) => {
          const first = live.lists[0]
          if (
            !first ||
            !(
              event.target === document.body ||
              (event.target instanceof HTMLElement && event.target.matches('main'))
            )
          )
            return
          event.preventDefault()
          focusItem({ type: 'list', id: first.id })
        },
        options: { preventDefault: false, stopPropagation: false },
      },
    ],
    {
      enabled: () =>
        !panel && !document.querySelector('main[data-dragging=true], [role=menu], textarea:focus'),
      ignoreDefaultPrevented: true,
      ignoreInputs: true,
    },
  )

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

  if (!viewer) return null
  if (live.end) return <BoardUnavailable reason={live.end} />

  return (
    <BoardContext
      value={{
        ...live,
        ...shortcuts,
        viewer,
        today,
        submit,
        show,
        notify,
        notice,
        filter,
        setFilter,
      }}
    >
      <div
        className="isolate flex h-dvh flex-col overflow-hidden"
        style={boardSurface(live.board.pattern, live.board.tone, pictureUrl(live.board))}
        data-board-surface
      >
        <Toolbar boardsOpen={panel?.kind === 'boards'} />
        <Columns />
        {panel && panel.kind !== 'boards' && <Panels panel={panel} key={panel.kind} />}
        {panel?.kind !== 'card' && (
          <div
            role="status"
            className={twMerge(
              'pointer-events-none fixed bottom-6 left-1/2 z-50 w-max max-w-[92vw] -translate-x-1/2 translate-y-3 rounded-2xl bg-charcoal px-4 py-3 text-white opacity-0 shadow-float transition-all',
              notice && 'translate-y-0 opacity-100',
            )}
          >
            {notice}
          </div>
        )}
      </div>
    </BoardContext>
  )
}

function Toolbar({ boardsOpen }: { boardsOpen: boolean }) {
  const hydrated = useHydrated()
  const { status, people, show, filter, setFilter, board, singleKeys, viewer, roster } =
    useWorkspace()
  const [mobileOpen, setMobileOpen] = useState(false)
  const filtering =
    filter.done !== 'all' || !!filter.label || filter.dated || filter.assigneeId !== undefined
  const actions = [
    { label: 'All boards', Icon: Folder, panel: 'boards', keys: singleKeys ? 'B' : undefined },
    { label: 'Search cards', Icon: Search, panel: 'search', keys: 'Control+K Meta+K' },
    { label: 'Filter cards', Icon: Filter, panel: 'filter' },
    {
      label: 'New card',
      Icon: PlusSquare,
      panel: 'new-card',
      keys: singleKeys ? 'N' : undefined,
      divider: true,
    },
    { label: 'New list', Icon: ListPlus, panel: 'list' },
    { label: 'Board settings', Icon: Sliders, to: '/b/$boardId/settings' },
    {
      label: 'Help & shortcuts',
      Icon: HelpIcon,
      panel: 'help',
      keys: singleKeys ? '?' : undefined,
      divider: true,
    },
  ] as const
  return (
    <>
      <header className="grid h-16 shrink-0 grid-cols-[1fr_auto_1fr] items-center px-3.5 md:h-19 md:px-5">
        <ToolRail mobileOpen={mobileOpen} setMobileOpen={setMobileOpen}>
          {actions.map(({ label, Icon, ...item }) => (
            <div key={label} className="flex flex-col items-center gap-1">
              {'divider' in item && <div className="my-1.5 h-px w-7 shrink-0 bg-white/15" />}
              {'to' in item ? (
                <Link
                  to="/b/$boardId/settings"
                  params={{ boardId: board.id }}
                  aria-label={label}
                  className={railItem}
                  activeProps={{ 'data-active': true }}
                  onClick={() => setMobileOpen(false)}
                >
                  <Icon size={18} />
                  <RailTip label={label} />
                </Link>
              ) : (
                <button
                  type="button"
                  aria-label={label}
                  className={railItem}
                  disabled={!hydrated && item.panel !== 'new-card'}
                  data-active={
                    (item.panel === 'filter' && filtering) ||
                    (item.panel === 'boards' && boardsOpen) ||
                    undefined
                  }
                  data-new-card={item.panel === 'new-card' || undefined}
                  aria-keyshortcuts={'keys' in item ? item.keys : undefined}
                  data-board-toggle={item.panel === 'boards' || undefined}
                  aria-expanded={item.panel === 'boards' ? boardsOpen : undefined}
                  onClick={() => {
                    setMobileOpen(false)
                    show(item.panel === 'boards' && boardsOpen ? null : { kind: item.panel })
                  }}
                >
                  <Icon size={18} />
                  <RailTip label={label} />
                </button>
              )}
            </div>
          ))}
        </ToolRail>
        <BoardSwitcher open={boardsOpen} />
        <div className="flex items-center gap-4 justify-self-end">
          <span
            role="status"
            aria-live="polite"
            className="hidden items-center text-xs font-medium text-stone-600 lg:flex"
            data-status={status}
          >
            {status === 'live' ? (
              <People people={people} />
            ) : (
              <Reconnecting connecting={status === 'connecting'} />
            )}
          </span>
          <button
            type="button"
            className="flex h-9 items-center justify-center gap-1.5 rounded-full bg-charcoal px-3.5 text-[13px] font-semibold text-white shadow-float hover:bg-ink"
            onClick={() => show({ kind: 'share' })}
            disabled={!hydrated}
            aria-label="Share board"
          >
            <LinkIcon size={17} />
            <span className="hidden sm:inline">Share</span>
          </button>
        </div>
      </header>
      {filtering && (
        <div className="mx-auto mb-4 flex max-w-[90vw] items-center rounded-full bg-violet-100 p-1 text-[13px] font-semibold text-accent [&_button]:flex [&_button]:items-center [&_button]:gap-2 [&_button]:rounded-full [&_button]:px-2 [&_button]:py-1 hover:[&_button]:bg-violet-200">
          <button type="button" className="min-w-0" onClick={() => show({ kind: 'filter' })}>
            <Filter size={15} className="shrink-0" />
            <span className="truncate">
              {[
                filter.done === 'all' ? '' : filter.done === 'done' ? 'Complete' : 'Incomplete',
                filter.assigneeId === undefined
                  ? ''
                  : filter.assigneeId === viewer.id
                    ? 'Assigned to me'
                    : roster.name(filter.assigneeId),
                filter.label,
                filter.dated && 'Has a due date',
              ]
                .filter(Boolean)
                .join(' · ')}
            </span>
          </button>
          <button type="button" onClick={() => setFilter(noFilter)} aria-label="Clear filters">
            <Close size={15} />
          </button>
        </div>
      )}
    </>
  )
}

// A dropped socket usually comes back within a frame or two, so the word must
// not flash. Hold the notice back for a moment and only speak up when the board
// really is waiting, which keeps a healthy session visually silent.
const reconnectDelay = 1500

function Reconnecting({ connecting }: { connecting: boolean }) {
  const [waiting, setWaiting] = useState(false)
  useEffect(() => {
    const timer = setTimeout(() => setWaiting(true), reconnectDelay)
    return () => clearTimeout(timer)
  }, [])
  if (!waiting) return null
  return (
    <motion.span
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      className="rounded-full bg-soft px-2.5 py-1 text-[11px] font-medium text-stone-600"
    >
      {connecting ? 'Connecting…' : 'Reconnecting…'}
    </motion.span>
  )
}

// Merge devices by membership and reserve a spot for the current user.
function People({ people }: { people: Participant[] }) {
  const { viewer } = useWorkspace()
  if (people.length <= 1) return null
  const self = viewer.id
  const shown = people.toSorted((a, b) => Number(b.id === self) - Number(a.id === self)).slice(0, 4)
  const names = shown.map((person) => (person.id === self ? `${person.name} (you)` : person.name))
  const count = `${people.length} people online`
  // Colours are hashed, so two people can land on the same
  // hue. Neighbours in the stack should be distinguishable: the first arrival
  // keeps its colour and a clash moves to the next free entry in the palette.
  const taken = new Set<ListColor>()
  const chips = shown.map((person) => {
    const stored = person.color
    const color = taken.has(stored)
      ? (avatarColors.find((candidate) => !taken.has(candidate)) ?? stored)
      : stored
    taken.add(color)
    return { person, color }
  })
  return (
    <>
      <span className="sr-only">{names.length ? `${count}: ${names.join(', ')}` : count}</span>
      <span aria-hidden="true" className="flex items-center -space-x-1.5">
        {chips.map(({ person, color }) => (
          <span
            key={person.id}
            title={person.id === self ? `${person.name} (you)` : person.name}
            className="grid size-6 place-items-center rounded-full text-[10px]/none font-semibold tracking-tight text-white ring-2 ring-white"
            style={{ backgroundColor: listPalette[color] }}
            data-avatar={color}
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
