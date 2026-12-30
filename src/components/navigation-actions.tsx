import { Link, useHydrated } from '@tanstack/react-router'
import { Popover, PopoverTrigger } from '@ui-sdk/react/popover'
import type { ReactNode } from 'react'
import type { useWorkspace } from '../client/workspace'
import {
  Filter,
  Folder,
  HelpIcon,
  LinkIcon,
  ListPlus,
  ChatBubble,
  PlusSquare,
  Search,
  Sliders,
} from './icons'
import { Switcher } from './switcher'
import { RailTip, railItem } from './tool-rail'

const homeActions = [
  { label: 'Find a board', Icon: Search, action: 'search' },
  { label: 'New board', Icon: PlusSquare, action: 'create' },
  { label: 'Workspace help', Icon: HelpIcon, action: 'help' },
] as const
export type HomeTools = Record<(typeof homeActions)[number]['action'], () => void>

export function HomeActions({
  tools,
  close,
}: {
  tools: { current: HomeTools | null }
  close: () => void
}) {
  const hydrated = useHydrated()
  return homeActions.map(({ label, Icon, action }) => (
    <button
      key={label}
      className={railItem}
      type="button"
      aria-label={label}
      disabled={!hydrated}
      onClick={() => {
        close()
        tools.current?.[action]()
      }}
    >
      <Icon size={18} />
      <RailTip label={label} />
    </button>
  ))
}

export type BoardTools = {
  boardId: string
  title: string
  show: ReturnType<typeof useWorkspace>['show']
  filtering: boolean
  picker: ReactNode
  singleKeys: boolean
}

export function BoardActions({
  boardId,
  tools,
  close,
}: {
  boardId: string
  tools: BoardTools | null
  close: () => void
}) {
  const { show, filtering, singleKeys } = tools ?? {}
  const boardsOpen = !!tools?.picker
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
  return actions.map(({ label, Icon, ...item }) => (
    <div key={label} className="flex w-full flex-col items-center gap-0.5">
      {'divider' in item && <div className="my-1 h-px w-7 shrink-0 bg-white/15" />}
      {'to' in item ? (
        <Link
          to="/b/$boardId/settings"
          params={{ boardId }}
          aria-label={label}
          className={railItem}
          activeProps={{ 'data-active': true }}
          onClick={() => close()}
        >
          <Icon size={18} />
          <RailTip label={label} />
        </Link>
      ) : (
        <button
          type="button"
          aria-label={label}
          className={railItem}
          disabled={!show && item.panel !== 'new-card'}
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
            close()
            show?.(item.panel === 'boards' && boardsOpen ? null : { kind: item.panel })
          }}
        >
          <Icon size={18} />
          <RailTip label={label} />
        </button>
      )}
    </div>
  ))
}

export function BoardPill({
  initialTitle,
  tools,
}: {
  initialTitle: string
  tools: BoardTools | null
}) {
  const title = tools?.title ?? initialTitle
  return (
    <Switcher
      board
      open={!!tools?.picker}
      onChange={(next) => tools?.show(next ? { kind: 'boards' } : null)}
      label={`Switch boards, current board: ${title}`}
      title={
        <>
          <span className="board-brand hidden font-display font-medium text-white/80 sm:inline">
            OpenBoard
          </span>
          <span aria-hidden="true" className="board-brand hidden text-white/45 sm:inline">
            /
          </span>
          <span className="truncate text-sm font-semibold">{title}</span>
        </>
      }
    >
      {tools?.picker}
    </Switcher>
  )
}

export function ChatTrigger({
  open = false,
  unread = 0,
  mentioned = false,
  onClick,
}: {
  open?: boolean
  unread?: number
  mentioned?: boolean
  onClick?: () => void
}) {
  return (
    <button
      type="button"
      aria-label={mentioned ? 'Board chat, you have an unread mention' : 'Board chat'}
      aria-expanded={open}
      disabled={!onClick}
      onClick={onClick}
      className="chat-toggle relative flex h-9 shrink-0 items-center justify-center gap-1.5 rounded-full bg-white px-2.5 text-[13px] font-semibold text-ink shadow-card hover:bg-violet-50 aria-expanded:bg-violet-100 aria-expanded:text-accent aria-expanded:ring-1 aria-expanded:ring-accent/25 md:px-3.5"
    >
      <ChatBubble size={18} className="text-accent" />
      <span className="hidden md:inline">Chat</span>
      {unread > 0 && (
        <span className="absolute -top-1 -right-1 grid min-w-4 place-items-center ring-2 ring-white rounded-full bg-accent px-1 text-[10px] font-semibold text-white">
          {mentioned && '@'}
          {unread > 9 ? '9+' : unread}
        </span>
      )}
    </button>
  )
}

export function ShareBoard({
  show,
  open = false,
  children,
}: {
  show?: BoardTools['show']
  open?: boolean
  children?: ReactNode
}) {
  return (
    <Popover open={open} onOpenChange={(next) => show?.(next ? { kind: 'share' } : null)}>
      <PopoverTrigger
        className="flex h-9 items-center justify-center gap-1.5 rounded-full bg-charcoal px-3.5 text-[13px] font-semibold text-white shadow-float hover:bg-ink aria-expanded:bg-ink aria-expanded:ring-2 aria-expanded:ring-white/60 disabled:opacity-100"
        disabled={!show}
        aria-label="Share board"
      >
        <LinkIcon size={17} />
        <span className="share-label hidden sm:inline">Share</span>
      </PopoverTrigger>
      {open && children}
    </Popover>
  )
}
