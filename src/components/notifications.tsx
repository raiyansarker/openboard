import { Link, useLocation, useRouteContext } from '@tanstack/react-router'
import { Popover, PopoverContent, PopoverTrigger } from '@ui-sdk/react/popover'
import { useEffect, useRef, useState } from 'react'
import { liveInbox } from '../client/live-inbox'
import { activity, isAssignment, notificationSearch } from '../domain/notifications'
import { getNotifications, readNotifications, unreadCount } from '../server/notifications'
import {
  ArrowLeft,
  ArrowRight,
  Bell,
  Check,
  ChevronDown,
  ListTodo,
  Message,
  SettingsIcon,
} from './icons'

type Feed = Awaited<ReturnType<typeof getNotifications>>
type Cursor = { createdAt: number; id: string }
type Props = { className: string; onNavigate: () => void }
const date = new Intl.DateTimeFormat(undefined, {
  month: 'short',
  day: 'numeric',
  hour: 'numeric',
  minute: '2-digit',
})
const shortDate = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric' })

function age(time: number) {
  const minutes = Math.floor((Date.now() - time) / 60000)
  if (minutes < 1) return 'Now'
  if (minutes < 60) return minutes + 'm'
  if (minutes < 1440) return Math.floor(minutes / 60) + 'h'
  return shortDate.format(time)
}

// Keep pagination stable. A group only includes visible events of the
// same kind and destination within half an hour of its newest event.
function groupActivity(items: Feed['items']) {
  const groups: Feed['items'][] = []
  for (const item of items) {
    const group = groups.find(
      ([first]) =>
        first &&
        first.kind === item.kind &&
        first.boardId === item.boardId &&
        first.cardId === item.cardId &&
        first.createdAt - item.createdAt <= 30 * 60_000,
    )
    if (group) group.push(item)
    else groups.push([item])
  }
  return groups
}

export function NotificationButton(props: Props) {
  const { viewer } = useRouteContext({ from: '__root__' })
  return viewer ? <Inbox key={viewer.id} member={viewer.id} {...props} /> : null
}

function Inbox({ member, className, onNavigate }: Props & { member: string }) {
  const location = useLocation({ select: (s) => s.href })
  const [openedAt, setOpenedAt] = useState<string>()
  const open = openedAt === location
  const [unread, setUnread] = useState(0)
  const [unreadOnly, setUnreadOnly] = useState(false)
  const [pages, setPages] = useState<Cursor[]>([])
  const [feed, setFeed] = useState<Feed>()
  const [failed, setFailed] = useState(false)
  const [writes, setWrites] = useState(0)
  const saving = writes > 0
  const [writeFailed, setWriteFailed] = useState(false)
  const retry = useRef<() => void>(undefined)
  useEffect(() => liveInbox(member, () => retry.current?.()), [member])
  const scroll = useRef<HTMLDivElement>(null)
  const before = pages.at(-1)
  const newest = pages[0] ? undefined : feed?.items[0]
  const last = feed?.items.at(-1)
  function show(next: Cursor[]) {
    setPages(next)
    setFeed(undefined)
    setFailed(false)
    scroll.current?.scrollTo(0, 0)
  }
  function close() {
    setOpenedAt(undefined)
    onNavigate()
  }
  useEffect(() => {
    if (openedAt && openedAt !== location) setOpenedAt(undefined)
  }, [location, openedAt])

  useEffect(() => {
    if (saving) return
    let disposed = false
    let pending = false
    let again = false
    let retryTimer: number | undefined
    async function refresh() {
      if (disposed || document.hidden) return
      if (pending) {
        again = true
        return
      }
      clearTimeout(retryTimer)
      pending = true
      try {
        if (open) {
          const result = await getNotifications({ data: { member, unreadOnly, before } })
          if (disposed) return
          setUnread(result.unread)
          if (before && !result.items.length) {
            setPages((current) => current.slice(0, -1))
            setFeed(undefined)
          } else setFeed(result)
        } else {
          const count = await unreadCount({ data: member })
          if (!disposed) setUnread(count)
        }
        if (!disposed) setFailed(false)
      } catch {
        if (!disposed) {
          setFailed(true)
          retryTimer = window.setTimeout(refresh, 30000)
          setFeed(undefined)
          setUnread(0)
        }
      } finally {
        pending = false
        if (again && !disposed) {
          again = false
          void refresh()
        }
      }
    }
    retry.current = refresh
    void refresh()
    document.addEventListener('visibilitychange', refresh)
    window.addEventListener('focus', refresh)
    return () => {
      disposed = true
      retry.current = undefined
      clearTimeout(retryTimer)
      document.removeEventListener('visibilitychange', refresh)
      window.removeEventListener('focus', refresh)
    }
  }, [member, open, unreadOnly, before, saving])

  async function mark(change: { ids: string[]; read: boolean } | { through: number }) {
    setWrites((n) => n + 1)
    setWriteFailed(false)
    try {
      await readNotifications({ data: { member, ...change } })
      const all = 'through' in change
      const readAt = all || change.read ? Date.now() : null
      setUnread((n) =>
        all ? 0 : Math.max(0, n + (change.read ? -change.ids.length : change.ids.length)),
      )
      setFeed(
        (current) =>
          current && {
            ...current,
            items: current.items
              .map((item) => {
                if (all ? item.createdAt > change.through : !change.ids.includes(item.id))
                  return item
                return { ...item, readAt }
              })
              .filter((item) => !unreadOnly || item.readAt === null),
          },
      )
    } catch {
      setWriteFailed(true)
    } finally {
      setWrites((n) => n - 1)
    }
  }

  function renderItem(item: Feed['items'][number]) {
    const isUnread = item.readAt === null
    const assignment = isAssignment(item.kind)
    const toggle = isUnread ? 'Mark as read' : 'Mark as unread'
    return (
      <div
        key={item.id}
        className="group relative flex items-start rounded-xl hover:bg-soft focus-within:bg-soft"
      >
        <Link
          to="/b/$boardId"
          params={{ boardId: item.boardId }}
          search={notificationSearch(item.kind, item.cardId)}
          data-unread={isUnread || undefined}
          onClick={() => {
            if (isUnread) void mark({ ids: [item.id], read: true })
            close()
          }}
          className="flex min-w-0 flex-1 items-start gap-2.5 rounded-xl py-3 pr-9 pl-2.5 text-[13px] leading-5 data-unread:[&_strong]:text-accent"
        >
          <span
            aria-hidden="true"
            className={
              'mt-0.5 grid size-8 shrink-0 place-items-center rounded-full ' +
              (assignment
                ? 'bg-emerald-50 text-emerald-800'
                : 'bg-violet-50 font-semibold text-accent')
            }
          >
            {assignment ? (
              <ListTodo size={16} />
            ) : item.kind === 'chat' ? (
              <Message size={16} />
            ) : (
              '@'
            )}
          </span>
          <div className="min-w-0 flex-1">
            <div className="flex items-baseline justify-between gap-2">
              <strong className="truncate font-semibold">{item.actor}</strong>
              <time
                className="shrink-0 text-[11px] text-muted"
                title={date.format(item.createdAt)}
                dateTime={new Date(item.createdAt).toISOString()}
              >
                {age(item.createdAt)}
              </time>
            </div>
            <p className="text-muted">{activity[item.kind]}</p>
            <p className="mt-0.5 line-clamp-2 font-medium wrap-anywhere">
              {item.cardTitle ?? item.boardName}
            </p>
            {item.cardTitle && <p className="truncate text-xs text-muted">{item.boardName}</p>}
          </div>
        </Link>
        <button
          type="button"
          aria-label={toggle}
          title={toggle}
          disabled={saving}
          onClick={() => void mark({ ids: [item.id], read: isUnread })}
          className="absolute top-2 right-0.5 grid size-8 place-items-center rounded-full hover:bg-ink/5"
        >
          <span
            className={
              'size-2 rounded-full ' +
              (isUnread
                ? 'bg-accent'
                : 'border border-stone-400 pointer-fine:opacity-0 pointer-fine:group-hover:opacity-100 pointer-fine:group-focus-within:opacity-100')
            }
          />
        </button>
      </div>
    )
  }

  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        if (next) {
          show([])
          setUnreadOnly(false)
        }
        setOpenedAt(next ? location : undefined)
      }}
    >
      <PopoverTrigger
        aria-label="Notifications"
        aria-description={unread + ' unread'}
        data-inbox-unread={unread > 0 || undefined}
        className={className + ' aria-expanded:bg-white/15 aria-expanded:text-white'}
      >
        <Bell size={18} />
        {!open && (
          <span aria-hidden="true" className="rail-label">
            Notifications
          </span>
        )}
        {unread > 0 && (
          <span
            aria-hidden="true"
            className="absolute -top-0.5 -right-1 min-w-4 rounded-full bg-violet-200 px-1 text-center text-[10px] font-bold leading-4 text-ink ring-2 ring-charcoal"
          >
            {unread > 99 ? '99+' : unread}
          </span>
        )}
      </PopoverTrigger>
      <PopoverContent
        data-inbox=""
        aria-label="Notifications"
        side="right"
        align="center"
        sideOffset={10}
        collisionPadding={8}
        className="popup-surface z-[60] flex max-h-[min(34rem,var(--available-height),94dvh)] w-[min(24rem,var(--available-width),calc(100vw-1rem))] flex-col overflow-hidden rounded-[20px] bg-white font-account text-ink shadow-panel ring-1 ring-ink/10"
      >
        <div className="flex items-center justify-between px-4 pt-3 pb-2">
          <h2 className="font-display text-[17px] font-semibold tracking-tight">Notifications</h2>
          <Link
            to="/settings/notifications"
            onClick={close}
            aria-label="Notification settings"
            title="Notification settings"
            className="grid size-8 place-items-center rounded-full text-muted hover:bg-soft hover:text-ink"
          >
            <SettingsIcon size={17} />
          </Link>
        </div>
        <div className="flex flex-wrap items-center gap-1 border-b border-line/70 px-3 pb-3">
          {[false, true].map((onlyUnread) => (
            <button
              key={String(onlyUnread)}
              type="button"
              aria-pressed={unreadOnly === onlyUnread}
              onClick={() => {
                if (unreadOnly !== onlyUnread) {
                  show([])
                  setUnreadOnly(onlyUnread)
                }
              }}
              className="flex min-h-8 items-center gap-1.5 rounded-full px-3 text-[13px] font-semibold text-muted hover:bg-soft aria-pressed:bg-charcoal aria-pressed:text-white"
            >
              {onlyUnread ? 'Unread' : 'All'}
              {onlyUnread && unread > 0 && <span className="text-xs tabular-nums">{unread}</span>}
            </button>
          ))}
          {newest && unread > 0 && (
            <button
              type="button"
              disabled={saving}
              aria-label="Mark all as read"
              title="Mark all as read"
              onClick={() => void mark({ through: newest.createdAt })}
              className="ml-auto flex min-h-8 items-center gap-1 rounded-full px-2 text-xs font-semibold text-accent hover:bg-violet-50"
            >
              <Check size={15} />
              <span className="hidden min-[420px]:inline">Mark all as read</span>
            </button>
          )}
        </div>
        <div
          ref={scroll}
          className="min-h-0 overflow-y-auto overscroll-contain p-1.5 [scrollbar-width:thin]"
        >
          {failed && (
            <button
              type="button"
              className="w-full rounded-lg bg-soft p-3 text-[13px] text-danger"
              onClick={() => retry.current?.()}
            >
              Couldn’t refresh. Retry
            </button>
          )}
          {writeFailed && (
            <p role="alert" className="p-3 text-sm text-danger">
              Read status wasn’t saved. Please try again.
            </p>
          )}
          {!feed ? (
            !failed && (
              <p role="status" className="p-6 text-center text-sm text-muted">
                Checking for updates…
              </p>
            )
          ) : !feed.items.length ? (
            <div className="mx-auto flex max-w-60 flex-col items-center gap-2 px-2 py-9 text-center text-sm">
              <span className="mb-1 grid size-11 place-items-center rounded-full bg-violet-50 text-accent">
                {unreadOnly ? <Check size={20} /> : <Bell size={20} />}
              </span>
              <strong>{unreadOnly ? 'You’re all caught up' : 'No notifications yet'}</strong>
              <p className="text-[13px] leading-5 text-muted">
                {unreadOnly
                  ? 'New activity will appear here.'
                  : 'Find mentions and assignments from your team here.'}
              </p>
            </div>
          ) : (
            groupActivity(feed.items).map((items) => {
              const first = items[0]
              if (!first) return null
              if (items.length === 1) return renderItem(first)
              const unreadIds = items.filter((item) => !item.readAt).map((item) => item.id)
              return (
                <details key={first.id} className="group/thread rounded-xl open:bg-soft/60">
                  <summary className="flex cursor-pointer list-none items-center gap-2 rounded-xl px-2.5 py-3 hover:bg-soft [&::-webkit-details-marker]:hidden">
                    <span className="grid size-8 shrink-0 place-items-center rounded-full bg-violet-100 text-[13px] font-semibold text-accent">
                      {items.length}
                    </span>
                    <span className="min-w-0 flex-1 text-[13px] leading-5">
                      <span className="block truncate font-semibold">
                        {first.cardTitle ?? first.boardName}
                      </span>
                      <span className="block truncate text-muted">
                        {first.actor} {activity[first.kind]}
                      </span>
                      <span className="flex items-center gap-2 text-xs text-muted">
                        <time
                          title={date.format(first.createdAt)}
                          dateTime={new Date(first.createdAt).toISOString()}
                        >
                          {age(first.createdAt)}
                        </time>
                        {unreadIds.length > 0 && (
                          <span className="font-medium text-accent">{unreadIds.length} unread</span>
                        )}
                      </span>
                    </span>
                    <ChevronDown size={15} className="text-muted group-open/thread:rotate-180" />
                  </summary>
                  {unreadIds.length > 0 && (
                    <button
                      type="button"
                      disabled={saving}
                      className="ml-12 min-h-8 px-1 text-xs font-semibold text-accent hover:underline"
                      onClick={() => void mark({ ids: unreadIds, read: true })}
                    >
                      Mark group as read
                    </button>
                  )}
                  {items.map(renderItem)}
                </details>
              )
            })
          )}
        </div>
        {(before || feed?.hasMore) && (
          <div className="flex items-center justify-between border-t border-line px-3 py-2 text-[13px] font-semibold text-accent">
            <button
              type="button"
              className="flex items-center gap-1 rounded-lg p-2 hover:bg-soft disabled:invisible"
              disabled={!before}
              onClick={() => show(pages.slice(0, -1))}
            >
              <ArrowLeft size={14} /> Newer
            </button>
            <button
              type="button"
              className="flex items-center gap-1 rounded-lg p-2 hover:bg-soft disabled:invisible"
              disabled={!last || !feed?.hasMore}
              onClick={() => last && show([...pages, { createdAt: last.createdAt, id: last.id }])}
            >
              Older <ArrowRight size={14} />
            </button>
          </div>
        )}
      </PopoverContent>
    </Popover>
  )
}
