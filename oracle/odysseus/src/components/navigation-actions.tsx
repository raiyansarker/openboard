import { Link, useHydrated, useRouteContext } from '@tanstack/react-router'
import type { ReactNode } from 'react'
import type { useWorkspace } from '../client/workspace'
import {
  Archive,
  Filter,
  Folder,
  HelpIcon,
  LinkIcon,
  ListPlus,
  Conversations,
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
    { label: 'Archived cards', Icon: Archive, to: '/b/$boardId/archive' },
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
          to={item.to}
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
  const { navigation } = useRouteContext({ from: '__root__' })
  const organization = navigation?.organization.name
  const title = tools?.title ?? initialTitle
  return (
    <Switcher
      variant="board"
      open={!!tools?.picker}
      onChange={(next) => tools?.show(next ? { kind: 'boards' } : null)}
      label={`Switch boards, current board: ${title}`}
      title={
        <>
          {organization && (
            <>
              <span
                className="max-w-[max(3rem,35%)] shrink-0 truncate font-medium text-white/80 max-[360px]:hidden sm:max-w-[max(4rem,40%)]"
                title={organization}
              >
                {organization}
              </span>
              <span aria-hidden="true" className="text-white/40 max-[360px]:hidden">
                /
              </span>
            </>
          )}
          <span className="truncate" title={title}>
            {title}
          </span>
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
      title={open ? 'Close board chat' : 'Board chat'}
      className="chat-toggle relative grid size-9 shrink-0 pointer-coarse:size-10 place-items-center rounded-full bg-white/75 text-charcoal shadow-card backdrop-blur-md hover:bg-white aria-expanded:bg-charcoal/95 aria-expanded:text-white"
    >
      <Conversations size={17} />
      <span className="sr-only">Chat</span>
      {unread > 0 && (
        <span className="absolute -top-0.5 -right-0.5 grid h-4 min-w-4 place-items-center rounded-full bg-accent px-1 text-[11px] font-bold text-white ring-2 ring-white">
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
  leading,
  children,
}: {
  show?: BoardTools['show']
  open?: boolean
  leading?: ReactNode
  children?: ReactNode
}) {
  return (
    <Switcher
      variant="share"
      label="Share board"
      disabled={!show}
      open={open}
      onChange={(next) => show?.(next ? { kind: 'share' } : null)}
      leading={leading}
      title={
        <>
          <LinkIcon size={17} />
          <span className="share-label hidden sm:inline">Share</span>
        </>
      }
    >
      {children}
    </Switcher>
  )
}
