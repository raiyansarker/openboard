import { matchesKeyboardEvent, useHotkeys } from '@tanstack/react-hotkeys'
import { useNavigate, useRouteContext, useRouter } from '@tanstack/react-router'
import { motion } from 'motion/react'
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { twMerge } from 'tailwind-merge'
import type { PhotoFiles } from '../client/api'
import { type BoardTarget, focusItem } from '../client/board-navigation'
import { useToday } from '../client/dates'
import { useSingleKeys } from '../client/shortcuts'
import { useBoard } from '../client/use-board'
import { useResolveMembers } from '../client/use-board-roster'
import { BoardContext, noFilter, type Panel, useWorkspace } from '../client/workspace'
import type { Command } from '../domain/commands'
import {
  avatarColor,
  avatarColors,
  type ListColor,
  listPalette,
  type Participant,
  type Snapshot,
} from '../domain/model'
import { BoardUnavailable } from './board-access'
import { BoardChat, ChatButton } from './board-chat'
import { boardSurface, pictureUrl } from './board-design'
import { ShareContent } from './board-share'
import { BoardMark, OrganizationPicker } from './boards'
import { Columns } from './columns'
import { Close, Filter, Sparkles } from './icons'
import { ShareBoard } from './navigation-actions'
import { Panels } from './panels'
import { PersonTips, PersonTipTrigger } from './person-tips'
import { Avatar } from './workspace-menus'
import { useNavigationSlots } from './workspace-layout'

declare module '@tanstack/react-router' {
  interface HistoryState {
    cardFromBoard?: boolean
  }
}

export function BoardPage({
  initial,
  linkedCard,
  linkedChat,
  linkedComments,
}: {
  initial: Snapshot
  linkedCard?: string
  linkedChat?: boolean
  linkedComments?: boolean
}) {
  const { viewer } = useRouteContext({ from: '__root__' })
  const { history } = useRouter()
  const navigate = useNavigate({ from: '/b/$boardId' })
  const live = useBoard(initial, viewer)
  const [switching, setSwitching] = useState(false)
  const today = useToday()
  const shortcuts = useSingleKeys()
  useEffect(() => {
    document.title = `${live.board.title} · OpenBoard`
  }, [live.board.title])
  const [panel, setPanel] = useState<Panel | null>(null)
  // A shared link can land several columns or screens away. Position the
  // board under the sheet without taking focus from the editor or moving
  // the board on ordinary clicks.
  const entryCard = useRef(linkedCard)
  useEffect(() => {
    const id = entryCard.current
    if (!id) return
    const frame = requestAnimationFrame(() => {
      document.querySelector(`[data-card-id="${CSS.escape(id)}"]`)?.scrollIntoView({
        behavior: 'instant',
        block: 'center',
        inline: 'center',
      })
    })
    return () => cancelAnimationFrame(frame)
  }, [])

  useEffect(() => {
    // Back, Forward and shared links can change the sheet independently.
    // Keep the comment focus requested by a local click on this same card.
    // Opening one frame late lets the dialog mount into a settled page;
    // mounting during hydration leaves its placement stuck at the top left.
    const frame = requestAnimationFrame(() => {
      setPanel((current) => {
        if (!linkedCard) return current?.kind === 'card' ? null : current
        if (current?.kind === 'card' && current.id === linkedCard) return current
        return { kind: 'card', id: linkedCard, comments: linkedComments ? 'read' : undefined }
      })
    })
    return () => cancelAnimationFrame(frame)
  }, [linkedCard, linkedComments])
  const { sidebar } = useNavigationSlots()
  // The panel state is memory only: a reload lands with chat closed.
  const [chatOpen, setChatOpen] = useState(false)
  useEffect(() => {
    if (!linkedChat) return
    setChatOpen(true)
    void navigate({ search: {}, replace: true })
  }, [linkedChat, navigate, setChatOpen])
  const [filter, setFilter] = useState(noFilter)
  useEffect(() => {
    if (!chatOpen || panel) return
    // Let pickers and other board controls consume Escape first.
    function closeChat(event: KeyboardEvent) {
      if (
        event.defaultPrevented ||
        event.isComposing ||
        event.repeat ||
        !matchesKeyboardEvent(event, 'Escape') ||
        document.querySelector('main[data-dragging=true], [role=menu], [data-inbox]')
      )
        return
      event.preventDefault()
      setChatOpen(false)
      requestAnimationFrame(() => {
        document.querySelector<HTMLButtonElement>('.chat-toggle')?.focus({ preventScroll: true })
      })
    }
    window.addEventListener('keydown', closeChat)
    return () => window.removeEventListener('keydown', closeChat)
  }, [chatOpen, panel])
  const [reveal, setReveal] = useState<BoardTarget>()
  const [notice, setNotice] = useState('')
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  const show = useCallback(
    (next: Panel | null) => {
      setNotice('')
      if (next?.kind === 'card') setReveal(undefined)
      setPanel(next)
      // Read history synchronously so quick arrow presses can replace an
      // entry even before React has committed the previous navigation.
      const { state, search } = history.location
      const current = new URLSearchParams(search).get('card')
      const card = next?.kind === 'card' ? next.id : null
      if (card === current) return
      // Local actions have already passed the sheet's draft and save guards.
      // Keep one entry for a review session, even after browsing many cards.
      if (!card && current) {
        if (!next) setReveal({ type: 'card', id: current })
        if (state.cardFromBoard) {
          history.back({ ignoreBlocker: true })
          return
        }
      }
      void navigate({
        to: '.',
        search: card ? { card } : {},
        state: card ? { cardFromBoard: !current || state.cardFromBoard } : {},
        replace: !!current,
        resetScroll: false,
        ignoreBlocker: true,
      })
    },
    [history, navigate],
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
  // Activating a different team retires this board's socket before the next
  // loader finishes. Keep the outgoing surface only during that handoff.
  if (live.end && !(switching && live.end === 'unavailable'))
    return <BoardUnavailable reason={live.end} />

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
      <PersonTips>
        <div
          // Keep every background layer viewport-sized as the available board width changes.
          className="isolate flex h-dvh w-screen flex-col overflow-hidden pt-16 pr-[calc(100vw-100cqw)] md:pt-19"
          style={boardSurface(live.board.pattern, live.board.tone, pictureUrl(live.board))}
          inert={switching}
          data-board-surface
        >
          <Toolbar
            switching={switching}
            setSwitching={setSwitching}
            boardsOpen={panel?.kind === 'boards'}
            shareOpen={panel?.kind === 'share'}
            chatOpen={chatOpen}
            onChat={setChatOpen}
          />
          <div className="flex min-h-0 min-w-0 flex-1">
            <Columns />
          </div>
          {sidebar(<BoardChat open={chatOpen} onClose={() => setChatOpen(false)} />)}
          {panel && panel.kind !== 'boards' && panel.kind !== 'share' && (
            <Panels panel={panel} key={panel.kind} />
          )}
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
      </PersonTips>
    </BoardContext>
  )
}

function Toolbar({
  switching,
  setSwitching,
  boardsOpen,
  shareOpen,
  chatOpen,
  onChat,
}: {
  switching: boolean
  setSwitching: (busy: boolean) => void
  boardsOpen: boolean
  shareOpen: boolean
  chatOpen: boolean
  onChat: (open: boolean) => void
}) {
  const { status, people, show, filter, setFilter, board, singleKeys, viewer, roster } =
    useWorkspace()
  const { setBoardTools, actions } = useNavigationSlots()
  const filtering =
    filter.done !== 'all' || !!filter.label || filter.dated || filter.assigneeId !== undefined
  const openBoard = boardsOpen ? board : null
  useLayoutEffect(() => {
    setBoardTools({
      boardId: board.id,
      title: board.title,
      show,
      filtering,
      singleKeys,
      picker: openBoard && (
        <OrganizationPicker
          switching={switching}
          setSwitching={setSwitching}
          board={openBoard}
          onClose={() => show(null)}
        />
      ),
    })
    return () => setBoardTools(null)
  }, [
    setBoardTools,
    board.id,
    board.title,
    show,
    filtering,
    openBoard,
    singleKeys,
    switching,
    setSwitching,
  ])
  return (
    <>
      {actions(
        <>
          {/* On narrow screens use the space beside the tools button for
                presence, keeping the title centered opposite Chat and Share. */}
          <span
            role="status"
            aria-live="polite"
            className="absolute left-15 flex items-center text-xs font-medium text-stone-600 md:left-20 lg:static"
            data-status={status}
          >
            {status === 'live' ? (
              <People people={people} />
            ) : (
              <Reconnecting connecting={status === 'connecting'} />
            )}
          </span>
          <ChatButton open={chatOpen} toggle={onChat} />
          <ShareBoard
            show={show}
            open={shareOpen}
            leading={
              <>
                <BoardMark board={board} className="size-6 rounded-lg" />
                <span className="truncate" title={board.title}>
                  {board.title}
                </span>
              </>
            }
          >
            <ShareContent />
          </ShareBoard>
        </>,
      )}
      {status === 'live' && <AgentPresence />}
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

function AgentPresence() {
  const { agents, cards, viewer } = useWorkspace()
  return (
    <div
      role="status"
      aria-label="AI activity"
      className="mx-auto max-h-[20dvh] max-w-[90%] space-y-1 overflow-auto empty:hidden [&:not(:empty)]:mb-3"
    >
      {agents.map((agent) => {
        const card = agent.cardId && cards.find((item) => item.id === agent.cardId)
        const target = card
          ? `“${card.title}”`
          : agent.action === 'coordinating'
            ? 'work'
            : 'this board'
        return (
          <div
            key={agent.id}
            className="mx-auto flex w-fit items-center gap-2 rounded-2xl bg-violet-50 px-3 py-1.5 text-xs text-violet-950"
          >
            <span className="flex shrink-0 items-center gap-1 font-semibold text-accent">
              <Sparkles size={15} /> AI
            </span>
            <span className="wrap-anywhere">
              <bdi className="font-semibold">{agent.client}</bdi> is {agent.action} {target} for{' '}
              <bdi className="font-semibold">
                {agent.memberId === viewer.id ? 'you' : agent.name}
              </bdi>
            </span>
          </div>
        )
      })}
    </div>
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
      className="rounded-full bg-soft px-2.5 py-1 text-[11px] font-medium text-stone-600 max-sm:fixed max-sm:bottom-4 max-sm:left-1/2 max-sm:-translate-x-1/2"
    >
      {connecting ? 'Connecting…' : 'Reconnecting…'}
    </motion.span>
  )
}

// Merge devices by membership and reserve a spot for the current user.
// Presence carries names only, so the scoped roster supplies photos and roles.
const presenceLimit = 3

function People({ people }: { people: Participant[] }) {
  const { viewer, roster, agents } = useWorkspace()
  // Presence carries names only, so the scoped roster supplies the photos and
  // the presence list drives its fetch. Hooks stay above the early return.
  useResolveMembers(
    roster.members,
    roster.refresh,
    people.map((person) => person.id),
  )
  if (people.length <= 1) return null
  const self = viewer.id
  const shown = people
    .toSorted((a, b) => Number(b.id === self) - Number(a.id === self))
    // Three people fit as three chips. Past that the last slot becomes the
    // count, so the stack never widens with the room.
    .slice(0, people.length > presenceLimit ? presenceLimit - 1 : presenceLimit)
  const names = shown.map((person) => (person.id === self ? `${person.name} (you)` : person.name))
  const count = `${people.length} people online`
  // Colours are hashed, so two people can land on the same hue. Neighbours in
  // the stack should be distinguishable: the first arrival keeps its colour and
  // a clash moves to the next free entry in the palette.
  const taken = new Set<ListColor>()
  const chips = shown.map((person) => {
    const stored = person.color ?? avatarColor(person.id)
    const color = taken.has(stored)
      ? (avatarColors.find((candidate) => !taken.has(candidate)) ?? stored)
      : stored
    taken.add(color)
    return { person, color }
  })
  return (
    <>
      <span className="sr-only">{names.length ? `${count}: ${names.join(', ')}` : count}</span>
      <span className="flex items-center -space-x-2 sm:-space-x-1.5">
        {chips.map(({ person, color }) => (
          <span className="relative" key={person.id}>
            <PersonTipTrigger
              tip={{ memberId: person.id, name: person.name, color }}
              render={
                <Avatar
                  name={person.name}
                  image={roster.members?.get(person.id)?.image}
                  title={person.id === self ? `${person.name} (you)` : person.name}
                  className="size-5 tracking-tight ring-2 ring-white sm:size-6"
                  style={{ backgroundColor: listPalette[color] }}
                  data-avatar={color}
                />
              }
            />
            {agents.some((agent) => agent.memberId === person.id) && (
              <span
                aria-hidden="true"
                data-agent-badge
                className="pointer-events-none absolute -bottom-1 -left-1 z-10 grid size-3.5 place-items-center rounded-full bg-accent text-white ring-1 ring-white"
              >
                <Sparkles size={11} />
              </span>
            )}
          </span>
        ))}
        {people.length > shown.length && (
          <span className="grid size-5 place-items-center rounded-full bg-soft text-[10px] font-semibold text-muted ring-2 ring-white sm:size-6">
            +{people.length - shown.length}
          </span>
        )}
      </span>
    </>
  )
}
