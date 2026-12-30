import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useWorkspace } from '../client/workspace'
import { type ChatMessage, listPalette } from '../domain/model'
import { ChatComposer } from './chat-composer'
import { ChatBubble, Close } from './icons'
import { MentionTag } from './mentions'
import { ChatTrigger } from './navigation-actions'
import { Avatar } from './workspace-menus'

const clock = new Intl.DateTimeFormat('en-US', { hour: 'numeric', minute: '2-digit' })
const day = new Intl.DateTimeFormat('en-US', { dateStyle: 'medium' })

export function useChatPanel(boardId: string, viewerId?: string) {
  const key = `openboard:chat:${viewerId}:${boardId}`
  const [open, setOpen] = useState(false)
  useLayoutEffect(() => {
    try {
      setOpen(localStorage.getItem(key) === 'open')
    } catch {
      // The panel still works when browser storage is disabled.
    }
  }, [key])

  const toggle = useCallback(
    (next: boolean) => {
      setOpen(next)
      try {
        if (next) localStorage.setItem(key, 'open')
        else localStorage.removeItem(key)
      } catch {
        // Only the open preference is persisted. Drafts stay in memory.
      }
    },
    [key],
  )
  return [open, toggle] as const
}

export function ChatButton({ open, toggle }: { open: boolean; toggle: (open: boolean) => void }) {
  const { chat, viewer } = useWorkspace()
  const [seenAt, setSeenAt] = useState(() => Date.now())
  useEffect(() => {
    if (open) setSeenAt(chat.at(-1)?.at ?? Date.now())
  }, [open, chat])
  const unread = open
    ? []
    : chat.filter((entry) => entry.at > seenAt && entry.memberId !== viewer.id)
  const mentioned = unread.some((entry) =>
    entry.mentions?.some((hit) => hit.memberId === viewer.id),
  )
  return (
    <ChatTrigger
      open={open}
      unread={unread.length}
      mentioned={mentioned}
      onClick={() => toggle(!open)}
    />
  )
}

export function BoardChat({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { people, status } = useWorkspace()
  const live = status === 'live'
  return (
    <aside
      aria-label="Board chat"
      className="board-chat h-dvh"
      inert={!open}
      aria-hidden={!open}
      data-open={open || undefined}
    >
      <div className="flex h-full w-(--chat-width) flex-col border-l border-line bg-white">
        <header className="flex h-16 shrink-0 items-center gap-3 border-b border-line px-5 md:h-19">
          <h2 className="font-display text-xl font-semibold tracking-tight">Board chat</h2>
          <span className="flex items-center gap-1.5 text-xs font-medium text-muted">
            <span
              className={
                live ? 'size-1.5 rounded-full bg-success' : 'size-1.5 rounded-full bg-muted'
              }
            />
            {live ? `${people.length} here` : 'Connecting…'}
          </span>
          <button
            type="button"
            aria-label="Close chat"
            onClick={onClose}
            className="ml-auto grid size-9 place-items-center rounded-xl text-muted hover:bg-soft hover:text-ink"
          >
            <Close size={18} />
          </button>
        </header>
        {open && <MessageList />}
        <ChatComposer open={open} />
      </div>
    </aside>
  )
}

function MessageList() {
  const { chat, viewer, roster } = useWorkspace()
  const today = day.format(Date.now())
  const [behind, setBehind] = useState(false)
  const log = useRef<HTMLDivElement>(null)
  const following = useRef(true)
  const latest = chat.at(-1)

  const jumpToLatest = useCallback(() => {
    const el = log.current
    if (el) el.scrollTop = el.scrollHeight
    following.current = true
    setBehind(false)
  }, [])

  useLayoutEffect(() => {
    if (following.current || latest?.memberId === viewer.id) jumpToLatest()
    else setBehind(true)
  }, [jumpToLatest, latest, viewer.id])

  return (
    <div className="relative flex min-h-0 flex-1">
      <div
        ref={log}
        role="log"
        aria-label="Messages"
        onScroll={({ currentTarget: el }) => {
          following.current = el.scrollHeight - el.scrollTop - el.clientHeight < 32
          if (following.current) setBehind(false)
        }}
        className="flex min-w-0 flex-1 flex-col overflow-y-auto overscroll-contain px-5 py-5 [scrollbar-width:thin]"
      >
        {!chat.length && (
          <div className="m-auto max-w-60 text-center">
            <ChatBubble size={30} className="mx-auto mb-4 text-accent" />
            <p className="font-display text-lg font-semibold">Start a conversation</p>
            <p className="mt-1 text-[13px] leading-5 text-muted">
              Board members can read the latest 60 messages, even if they join later.
            </p>
          </div>
        )}
        {chat.map((entry, index) => {
          const mine = entry.memberId === viewer.id
          const previous = chat[index - 1]
          const date = day.format(entry.at)
          const newDay = !previous || date !== day.format(previous.at)
          const grouped =
            !newDay && previous.memberId === entry.memberId && entry.at - previous.at < 180000
          return (
            <article
              key={entry.id}
              className={newDay && previous ? 'mt-4 shrink-0' : 'shrink-0'}
              data-chat={entry.memberId}
            >
              {newDay && (
                <div className="mb-5 flex items-center gap-3 text-xs font-medium text-muted after:h-px after:flex-1 after:bg-line">
                  {date === today ? 'Today' : date}
                </div>
              )}
              <div className={`relative pl-11 ${grouped ? 'mt-1' : newDay ? '' : 'mt-5'}`}>
                {!grouped && (
                  <div className="mb-0.5 flex items-baseline gap-2">
                    <div className="absolute top-0 left-0">
                      <Avatar
                        name={entry.name}
                        image={roster.members?.get(entry.memberId)?.image}
                        className="size-8 text-xs"
                        style={{ backgroundColor: listPalette[entry.color] }}
                      />
                    </div>
                    <span className="truncate text-sm font-semibold">{entry.name}</span>
                    {mine && <span className="text-xs font-medium text-accent">(you)</span>}
                    <time
                      dateTime={new Date(entry.at).toISOString()}
                      className="shrink-0 text-[11px] text-muted"
                    >
                      {clock.format(entry.at)}
                    </time>
                  </div>
                )}
                <p className="text-sm leading-[1.55] whitespace-pre-wrap wrap-anywhere">
                  <MessageText entry={entry} />
                </p>
              </div>
            </article>
          )
        })}
      </div>
      {behind && (
        <button
          type="button"
          onClick={jumpToLatest}
          className="absolute bottom-2 left-1/2 -translate-x-1/2 rounded-full bg-charcoal px-3 py-1.5 text-xs font-medium whitespace-nowrap text-white shadow-float"
        >
          New messages ↓
        </button>
      )}
    </div>
  )
}

function MessageText({ entry }: { entry: ChatMessage }) {
  const { viewer } = useWorkspace()
  if (!entry.mentions?.length) return entry.text
  const parts = []
  let cursor = 0
  for (const { start, end, memberId } of entry.mentions) {
    const mine = memberId === viewer.id
    parts.push(
      entry.text.slice(cursor, start),
      <MentionTag key={start} name={entry.text.slice(start + 1, end)} mine={mine} />,
    )
    cursor = end
  }
  return (
    <>
      {parts}
      {entry.text.slice(cursor)}
    </>
  )
}
