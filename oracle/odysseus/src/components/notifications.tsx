import { Link, useLocation, useRouteContext } from '@tanstack/react-router'
import { Popover, PopoverContent, PopoverTrigger } from '@ui-sdk/react/popover'
import { useEffect, useRef, useState } from 'react'
import { liveInbox } from '../client/live-inbox'
import { initials } from '../domain/model'
import { activity, isAssignment, notificationSearch } from '../domain/notifications'
import { getNotifications, readNotifications, unreadCount } from '../server/notifications'
import {
  ArrowLeft,
  ArrowRight,
  AtSign,
  Bell,
  Check,
  ChevronDown,
  Close,
  Inbox as InboxIcon,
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

type Notice = Feed['items'][number]

function ActivityIcon({ item }: { item: Notice }) {
  const assignment = isAssignment(item.kind)
  const chat = item.kind === 'chat'
  const Icon = assignment ? ListTodo : chat ? Message : AtSign
  const tint = assignment ? 'bg-emerald-200' : chat ? 'bg-sky-200' : 'bg-violet-200'
  return (
    <span
      aria-hidden="true"
      className={`relative mt-0.5 grid size-9 shrink-0 place-items-center rounded-full text-[13px] font-[650] text-charcoal ${tint}`}
    >
      {initials(item.actor)}
      <span className="absolute -right-1 -bottom-1 grid size-4.5 place-items-center rounded-full bg-charcoal text-white ring-1 ring-charcoal">
        <Icon size={12} />
      </span>
    </span>
  )
}

function ActivityText({ item }: { item: Notice }) {
  return (
    <span className="block min-w-0 flex-1 text-[13px] leading-[18px] text-stone-300">
      <span className="line-clamp-3 wrap-anywhere">
        <strong className="font-[640] text-white">{item.actor}</strong> {activity[item.kind]}
      </span>
      <span className="mt-1 line-clamp-2 text-[15px] leading-5 font-[570] tracking-[-0.012em] text-white wrap-anywhere">
        {item.cardTitle ?? item.boardName}
      </span>
      {item.cardTitle && (
        <span className="mt-0.5 block truncate text-xs text-stone-300">{item.boardName}</span>
      )}
    </span>
  )
}

function Timestamp({ item }: { item: Notice }) {
  return (
    <time
      className="shrink-0 text-xs leading-[18px] text-stone-300 tabular-nums"
      title={date.format(item.createdAt)}
      dateTime={new Date(item.createdAt).toISOString()}
    >
      {age(item.createdAt)}
    </time>
  )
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

  function renderItem(item: Notice) {
    const isUnread = item.readAt === null
    const toggle = isUnread ? 'Mark as read' : 'Mark as unread'
    return (
      <div
        key={item.id}
        className="group relative rounded-2xl motion-safe:transition-colors focus-within:bg-white/8 hover:bg-white/8"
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
          className="flex items-start gap-3.5 rounded-2xl px-3 py-3.5 motion-safe:transition-colors data-unread:bg-white/5"
        >
          <ActivityIcon item={item} />
          <ActivityText item={item} />
          <Timestamp item={item} />
        </Link>
        <button
          type="button"
          aria-label={toggle}
          title={toggle}
          disabled={saving}
          onClick={() => void mark({ ids: [item.id], read: isUnread })}
          className="absolute top-8 right-1 grid size-9 place-items-center rounded-full hover:bg-white/10"
        >
          <span
            className={
              'size-2 rounded-full ' +
              (isUnread
                ? 'bg-violet-200 ring-4 ring-violet-200/10'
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
        className="z-[60] flex h-[min(32rem,var(--available-height),94dvh)] w-[min(25rem,var(--available-width),calc(100vw-1rem))] flex-col overflow-hidden rounded-[24px] bg-charcoal/95 font-account text-white shadow-panel selection:bg-violet-200 selection:text-charcoal ring-1 ring-white/10 ring-inset backdrop-blur-xl [color-scheme:dark] [&_:focus-visible]:outline-offset-[-2px] [&_:focus-visible]:outline-violet-200"
      >
        <div className="flex shrink-0 items-center gap-1 pt-3 pr-3 pl-5">
          <h2 className="mr-auto text-[19px] sm:text-[21px] font-[660] tracking-[-0.035em]">
            Notifications
          </h2>
          <Link
            to="/settings/notifications"
            onClick={close}
            aria-label="Notification settings"
            title="Notification settings"
            className="grid size-9 place-items-center rounded-full text-stone-300 hover:bg-white/10 hover:text-white"
          >
            <SettingsIcon size={18} />
          </Link>
          <button
            type="button"
            aria-label="Close notifications"
            onClick={() => setOpenedAt(undefined)}
            className="grid size-9 place-items-center rounded-full text-stone-300 hover:bg-white/10 hover:text-white"
          >
            <Close size={17} />
          </button>
        </div>
        <div className="flex shrink-0 items-center gap-4 border-b border-white/10 px-5 pt-1">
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
              className="relative -mb-px flex min-h-11 items-center gap-1.5 px-0.5 text-sm font-[580] text-stone-300 hover:text-white aria-pressed:text-white after:absolute after:inset-x-0 after:bottom-0 after:h-0.5 after:scale-x-0 after:rounded-full after:bg-violet-200 motion-safe:after:transition-transform aria-pressed:after:scale-x-100"
            >
              {onlyUnread ? 'Unread' : 'All'}
              {onlyUnread && unread > 0 && (
                <span className="rounded-full bg-violet-200 px-1.5 text-[11px] leading-4 font-semibold text-charcoal tabular-nums">
                  {unread}
                </span>
              )}
            </button>
          ))}
          {newest && unread > 0 && (
            <button
              type="button"
              disabled={saving}
              aria-label="Mark all as read"
              title="Mark all as read"
              onClick={() => void mark({ through: newest.createdAt })}
              className="ml-auto flex min-h-9 min-w-9 items-center justify-center gap-1.5 rounded-lg px-1 text-xs font-medium text-violet-200 hover:text-white"
            >
              <Check size={15} />
              <span className="hidden sm:inline">Mark all as read</span>
            </button>
          )}
        </div>
        <div
          ref={scroll}
          className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-2 [scrollbar-width:thin] [scrollbar-gutter:stable]"
          aria-busy={!feed && !failed}
        >
          {failed && (
            <button
              type="button"
              className="inbox-state w-full rounded-lg bg-white/5 p-3 text-sm text-rose-200 hover:bg-white/10"
              onClick={() => retry.current?.()}
            >
              Couldn’t refresh. Retry
            </button>
          )}
          {writeFailed && (
            <p role="alert" className="p-3 text-sm text-rose-200">
              Read status wasn’t saved. Please try again.
            </p>
          )}
          {!feed ? (
            !failed && (
              <p
                role="status"
                className="inbox-state grid h-full place-items-center text-center text-sm text-stone-300"
              >
                Checking for updates…
              </p>
            )
          ) : !feed.items.length ? (
            <div className="inbox-state mx-auto flex min-h-full max-w-64 flex-col items-center justify-center gap-1.5 px-2 py-5 text-center">
              <span className="mb-2 grid size-12 place-items-center rounded-2xl bg-white/10 text-violet-200">
                {unreadOnly ? <Check size={24} /> : <InboxIcon size={25} />}
              </span>
              <strong className="text-[17px] font-[620] tracking-tight">
                {unreadOnly ? 'You’re all caught up' : 'No notifications yet'}
              </strong>
              <p className="text-sm leading-5 text-stone-300">
                {unreadOnly
                  ? 'You’ve read all your notifications.'
                  : 'Mentions and assignments will appear here.'}
              </p>
            </div>
          ) : (
            <div className="inbox-state space-y-1">
              {groupActivity(feed.items).map((items) => {
                const first = items[0]
                if (!first) return null
                if (items.length === 1) return renderItem(first)
                const unreadIds = items.filter((item) => !item.readAt).map((item) => item.id)
                return (
                  <details
                    key={first.id}
                    data-has-unread={unreadIds.length > 0 || undefined}
                    className="group/thread rounded-2xl data-has-unread:bg-white/5 open:bg-black/15"
                  >
                    <summary className="flex cursor-pointer list-none items-start gap-3.5 rounded-2xl px-3 py-3.5 hover:bg-white/8 [&::-webkit-details-marker]:hidden">
                      <ActivityIcon item={first} />
                      <span className="min-w-0 flex-1">
                        <ActivityText item={first} />
                        <span className="mt-1 block text-xs text-stone-300">
                          {items.length} updates
                          {unreadIds.length > 0 && (
                            <span className="text-violet-200"> · {unreadIds.length} unread</span>
                          )}
                        </span>
                      </span>
                      <span className="flex flex-col items-end gap-2">
                        <Timestamp item={first} />
                        <ChevronDown
                          size={16}
                          className="text-stone-300 motion-safe:transition-transform group-open/thread:rotate-180"
                        />
                      </span>
                    </summary>
                    {unreadIds.length > 0 && (
                      <button
                        type="button"
                        disabled={saving}
                        className="ml-14 min-h-9 px-1 text-[13px] font-semibold text-violet-200 hover:underline"
                        onClick={() => void mark({ ids: unreadIds, read: true })}
                      >
                        Mark group as read
                      </button>
                    )}
                    {items.map(renderItem)}
                  </details>
                )
              })}
            </div>
          )}
        </div>
        {(before || feed?.hasMore) && (
          <div className="flex shrink-0 items-center justify-between border-t border-white/10 px-3 py-2 text-[13px] font-semibold text-violet-200">
            <button
              type="button"
              className="flex items-center gap-1 rounded-lg p-2 hover:bg-white/10 disabled:invisible"
              disabled={!before}
              onClick={() => show(pages.slice(0, -1))}
            >
              <ArrowLeft size={14} /> Newer
            </button>
            <button
              type="button"
              className="flex items-center gap-1 rounded-lg p-2 hover:bg-white/10 disabled:invisible"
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
