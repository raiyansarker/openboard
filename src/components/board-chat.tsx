import { useEffect, useRef, useState } from 'react'
import { useWorkspace } from '../client/workspace'
import { listPalette } from '../domain/model'
import { Close, Message, Send } from './icons'
import { Avatar } from './workspace-menus'

const clock = new Intl.DateTimeFormat('en-US', { hour: 'numeric', minute: '2-digit' })

// The header trigger and the sheet share one boolean, because the sheet takes
// its width from the board rather than floating over it.
export function ChatButton({ open, toggle }: { open: boolean; toggle: (open: boolean) => void }) {
  const { chat, viewer } = useWorkspace()
  const [seenAt, setSeenAt] = useState(() => Date.now())
  const unread = open
    ? 0
    : chat.filter((entry) => entry.at > seenAt && entry.memberId !== viewer.id).length
  function onClick() {
    if (!open) setSeenAt(Date.now())
    toggle(!open)
  }
  return (
    <button
      type="button"
      aria-label="Board chat"
      aria-expanded={open}
      onClick={onClick}
      className="relative grid size-9 shrink-0 place-items-center rounded-full bg-white text-ink shadow-card hover:bg-soft aria-expanded:bg-soft"
    >
      <Message size={17} />
      {unread > 0 && (
        <span className="absolute -top-1 -right-1 grid min-w-4 place-items-center rounded-full bg-accent px-1 text-[10px] font-semibold text-white">
          {unread > 9 ? '9+' : unread}
        </span>
      )}
    </button>
  )
}

export function BoardChat({ onClose }: { onClose: () => void }) {
  const { chat, sendChat, people, roster, status, viewer } = useWorkspace()
  const [draft, setDraft] = useState('')
  const bottom = useRef<HTMLDivElement>(null)
  const live = status === 'live'

  useEffect(() => {
    if (!chat.length) return
    bottom.current?.scrollIntoView({ block: 'end' })
  }, [chat])

  function submit() {
    if (!sendChat(draft)) return
    setDraft('')
  }

  return (
    <aside
      aria-label="Board chat"
      className="flex min-h-0 w-full shrink-0 flex-col border-line border-l bg-white sm:w-[21rem] xl:w-[23rem]"
    >
      <header className="flex min-h-11 items-center gap-2 border-b border-line px-3.5">
        <Message size={15} className="text-muted" />
        <h2 className="text-[13px] font-semibold">Board chat</h2>
        <span className="text-xs text-muted">{people.length} here</span>
        <button
          type="button"
          aria-label="Close chat"
          onClick={onClose}
          className="ml-auto grid size-8 place-items-center rounded-full text-muted hover:bg-soft hover:text-ink"
        >
          <Close size={15} />
        </button>
      </header>
      <div
        aria-live="polite"
        className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto overscroll-contain px-3.5 py-3 [scrollbar-width:thin]"
      >
        {chat.length === 0 && (
          <p className="m-auto max-w-48 text-center text-xs leading-5 text-muted">
            Say something. Only the people on this board right now can see it.
          </p>
        )}
        {chat.map((entry) => {
          const mine = entry.memberId === viewer.id
          return (
            <article key={entry.id} className="flex items-start gap-2" data-chat={entry.memberId}>
              <Avatar
                name={entry.name}
                image={roster.members?.get(entry.memberId)?.image}
                className="size-7 text-[10px]"
                style={{ backgroundColor: listPalette[entry.color] }}
              />
              <div className="min-w-0 flex-1">
                <p className="flex items-baseline gap-1.5 text-[11px] text-muted">
                  <span className="truncate font-semibold text-ink">
                    {entry.name}
                    {mine && ' (you)'}
                  </span>
                  <time dateTime={new Date(entry.at).toISOString()} className="ml-auto shrink-0">
                    {clock.format(entry.at)}
                  </time>
                </p>
                <p className="wrap-anywhere text-[13px] leading-[1.45]">{entry.text}</p>
              </div>
            </article>
          )
        })}
        <div ref={bottom} />
      </div>
      <form
        className="flex items-center gap-1.5 border-t border-line px-2.5 py-2.5"
        onSubmit={(event) => {
          event.preventDefault()
          submit()
        }}
      >
        <input
          aria-label="Message"
          className="min-h-9 min-w-0 flex-1 rounded-full bg-soft px-3 text-[13px] outline-none focus:ring-2 focus:ring-accent/25"
          maxLength={500}
          placeholder={live ? 'Message everyone here…' : 'Chat needs a live connection'}
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          disabled={!live}
        />
        <button
          type="submit"
          aria-label="Send message"
          disabled={!live || !draft.trim()}
          className="grid size-9 shrink-0 place-items-center rounded-full bg-charcoal text-white disabled:opacity-40"
        >
          <Send size={15} />
        </button>
      </form>
    </aside>
  )
}
