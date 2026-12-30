import { Link, useRouteContext } from '@tanstack/react-router'
import { Popover, PopoverContent, PopoverTrigger } from '@ui-sdk/react/popover'
import { useCallback, useEffect, useRef, useState } from 'react'
import { activity, isAssignment, notificationSearch } from '../domain/notifications'
import { getNotifications, readNotifications } from '../server/notifications'
import { Bell, Check, ListTodo, SettingsIcon } from './icons'

const date = new Intl.DateTimeFormat(undefined, {
  month: 'short',
  day: 'numeric',
  hour: 'numeric',
  minute: '2-digit',
})
type Feed = Awaited<ReturnType<typeof getNotifications>>

export function NotificationButton({ rail = false }: { rail?: boolean }) {
  const { viewer } = useRouteContext({ from: '__root__' })
  return viewer ? <Inbox key={viewer.id} rail={rail} /> : null
}

function Inbox({ rail }: { rail: boolean }) {
  const [open, setOpen] = useState(false)
  const [feed, setFeed] = useState<Feed>()
  const [failed, setFailed] = useState(false)
  const [saving, setSaving] = useState(false)
  const seq = useRef(0)
  const refresh = useCallback(async () => {
    if (document.hidden) return
    const request = ++seq.current
    try {
      const data = await getNotifications()
      if (request !== seq.current) return
      setFeed(data)
      setFailed(false)
    } catch {
      if (request === seq.current) setFailed(true)
    }
  }, [])
  useEffect(() => {
    void refresh()
    const timer = window.setInterval(refresh, open ? 10000 : 30000)
    document.addEventListener('visibilitychange', refresh)
    window.addEventListener('focus', refresh)
    return () => {
      clearInterval(timer)
      document.removeEventListener('visibilitychange', refresh)
      window.removeEventListener('focus', refresh)
    }
  }, [refresh, open])

  async function mark(data: { id: string } | { through: number }) {
    setSaving(true)
    try {
      await readNotifications({ data })
      await refresh()
    } catch {
      setFailed(true)
    } finally {
      setSaving(false)
    }
  }
  const unread = feed?.unread ?? 0
  const latest = feed?.items[0]
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        aria-label="Notifications"
        title="Notifications"
        className={
          rail
            ? 'relative grid size-9 shrink-0 place-items-center rounded-full text-stone-300 hover:bg-white/10 aria-expanded:bg-white/15'
            : 'relative grid size-10 shrink-0 place-items-center rounded-full bg-white shadow-card ring-1 ring-ink/10 hover:bg-soft aria-expanded:text-accent'
        }
      >
        <Bell size={18} />
        {unread > 0 && (
          <span className="absolute -right-0.5 -top-0.5 min-w-4 rounded-full bg-accent px-1 text-center text-[10px] font-semibold leading-4 text-white">
            {unread > 99 ? '99+' : unread}
          </span>
        )}
      </PopoverTrigger>
      <PopoverContent
        aria-label="Notifications"
        side={rail ? 'right' : 'bottom'}
        align={rail ? 'center' : 'end'}
        sideOffset={10}
        collisionPadding={10}
        className="popup-surface z-50 flex max-h-[min(32rem,var(--available-height))] w-[min(23rem,var(--available-width),calc(100vw-1.5rem))] flex-col overflow-hidden rounded-[20px] border border-line bg-white font-account text-ink shadow-panel"
      >
        <div className="flex items-center gap-2 border-b border-line px-4 py-3">
          <h2 className="font-display text-base font-semibold">Notifications</h2>
          <span className="mr-auto text-xs text-muted">{unread ? unread + ' unread' : ''}</span>
          <Link
            to="/settings/notifications"
            aria-label="Notification settings"
            onClick={() => setOpen(false)}
            className="grid size-8 place-items-center rounded-lg text-muted hover:bg-soft"
          >
            <SettingsIcon />
          </Link>
        </div>
        <div className="min-h-0 overflow-y-auto overscroll-contain p-1.5 [scrollbar-width:thin]">
          {failed ? (
            <button
              type="button"
              className="block w-full p-4 text-sm text-danger"
              onClick={() => void refresh()}
            >
              Couldn’t update notifications. Retry
            </button>
          ) : !feed ? (
            <p className="p-5 text-center text-sm text-muted">Checking for updates…</p>
          ) : !latest ? (
            <div className="mx-auto flex max-w-64 flex-col items-center gap-2 py-9 text-center text-sm">
              <Bell size={24} className="mb-1 text-accent" />
              <strong>No notifications yet</strong>
              <p className="text-muted">
                Assignments and mentions from your team will appear here.
              </p>
            </div>
          ) : (
            feed.items.map((item) => (
              <Link
                key={item.id}
                to="/b/$boardId"
                params={{ boardId: item.boardId }}
                search={notificationSearch(item.kind, item.cardId)}
                data-unread={!item.readAt || undefined}
                onClick={() => {
                  if (!item.readAt) void mark({ id: item.id })
                  setOpen(false)
                }}
                className="flex items-start gap-3 rounded-xl px-2.5 py-3 text-sm hover:bg-soft data-unread:bg-violet-50/80 data-unread:hover:bg-violet-100"
              >
                <span className="grid size-8 shrink-0 place-items-center rounded-full bg-white font-semibold text-accent ring-1 ring-accent/15">
                  {isAssignment(item.kind) ? <ListTodo /> : '@'}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="wrap-anywhere">
                    <strong>{item.actor}</strong> {activity[item.kind]}
                  </p>
                  <p className="mt-0.5 truncate font-medium">{item.cardTitle ?? item.boardName}</p>
                  <div className="mt-1 flex gap-2 text-xs text-muted">
                    {item.cardTitle && <span className="truncate">{item.boardName}</span>}
                    <time className="shrink-0" dateTime={new Date(item.createdAt).toISOString()}>
                      {date.format(item.createdAt)}
                    </time>
                  </div>
                </div>
                {!item.readAt && <span className="mt-1.5 size-2 shrink-0 rounded-full bg-accent" />}
              </Link>
            ))
          )}
        </div>
        {latest && unread > 0 && (
          <button
            type="button"
            disabled={saving}
            onClick={() => void mark({ through: latest.createdAt })}
            className="flex items-center justify-center gap-2 border-t border-line py-3 text-[13px] font-semibold text-accent hover:bg-soft"
          >
            <Check />
            Mark all as read
          </button>
        )}
      </PopoverContent>
    </Popover>
  )
}
