import { Link, useHydrated } from '@tanstack/react-router'
import { Popover, PopoverTrigger } from '@ui-sdk/react/popover'
import type { ReactNode } from 'react'
import type { useWorkspace } from '../client/workspace'
import { Filter, Folder, HelpIcon, LinkIcon, ListPlus, PlusSquare, Search, Sliders } from './icons'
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
  show: ReturnType<typeof useWorkspace>['show']
  filtering: boolean
  boardsOpen: boolean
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
  const {
    show,
    filtering,
    boardsOpen = false,
    singleKeys,
  } = tools?.boardId === boardId ? tools : {}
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
  title,
  open = false,
  show,
  children,
}: {
  title: string
  open?: boolean
  show?: BoardTools['show']
  children?: ReactNode
}) {
  return (
    <Switcher
      board
      open={open}
      onChange={(next) => show?.(next ? { kind: 'boards' } : null)}
      label={`Switch boards, current board: ${title}`}
      title={
        <>
          <span className="hidden font-display font-medium text-white/80 sm:inline">OpenBoard</span>
          <span aria-hidden="true" className="hidden text-white/45 sm:inline">
            /
          </span>
          <span className="truncate text-sm font-semibold">{title}</span>
        </>
      }
    >
      {children}
    </Switcher>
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
        className="flex h-9 items-center justify-center gap-1.5 rounded-full bg-charcoal px-3.5 text-[13px] font-semibold text-white shadow-float hover:bg-ink aria-expanded:bg-ink aria-expanded:ring-2 aria-expanded:ring-white/60"
        disabled={!show}
        aria-label="Share board"
      >
        <LinkIcon size={17} />
        <span className="hidden sm:inline">Share</span>
      </PopoverTrigger>
      {open && children}
    </Popover>
  )
}
