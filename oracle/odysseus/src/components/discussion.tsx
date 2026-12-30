import { Popover, PopoverContent, PopoverTrigger } from '@ui-sdk/react/popover'
import { useEffect, useRef, useState } from 'react'
import { api, errorText } from '../client/api'
import { submitOnShortcut } from '../client/shortcuts'
import { useResolveMembers } from '../client/use-board-roster'
import { usePhotos } from '../client/use-photos'
import { useWorkspace } from '../client/workspace'
import type { Card, CardComment, CommentPage } from '../domain/model'
import { reactions } from '../domain/model'
import { can, ownsComment } from '../domain/permissions'
import { fromPlainText, hasContent, photoPath } from '../domain/rich-text'
import { MemberMark } from './card-face'
import { AddReaction, ChevronDown, Message, Reply as ReplyIcon, Send, Trash } from './icons'
import { PersonTipTrigger } from './person-tips'
import { useOperation } from './primitives'
import { RichContent, RichEditor } from './rich-editor'
import { Button } from './ui'

function CommentForm({
  cardId,
  parentId,
  focusOnMount,
  onDone,
}: {
  cardId: string
  parentId?: string
  focusOnMount?: boolean
  onDone?: () => void
}) {
  const { submit, board } = useWorkspace()
  const photos = usePhotos(board.id, cardId)
  const { busy, error, run } = useOperation()
  // Comments carry the signed-in identity. A rename belongs to the profile,
  // never to an individual box.
  const [body, setBody] = useState(() => fromPlainText(''))
  const [key, setKey] = useState(0)
  const empty = !hasContent(body)
  return (
    <form
      onKeyDownCapture={submitOnShortcut}
      data-unsent={!empty || busy || photos.preparing || undefined}
      data-comment={!parentId || undefined}
      className="space-y-2"
      onSubmit={(event) => {
        event.preventDefault()
        if (empty || busy || photos.preparing) return
        void run(async () => {
          await submit({ type: 'comment.create', cardId, body, parentId }, photos.uploads(body))
          setBody(fromPlainText(''))
          photos.reset()
          setKey((k) => k + 1)
          onDone?.()
        })
      }}
    >
      <RichEditor
        key={key}
        focusOnMount={focusOnMount ?? !!parentId}
        photos={photos}
        initial={body}
        onChange={setBody}
        label={parentId ? 'Reply' : 'Comment'}
        placeholder={parentId ? 'Write a reply…' : 'Write a comment…'}
        actions={
          <div className="ml-auto flex min-h-8 flex-wrap items-center justify-end gap-2 pl-1">
            {parentId && (
              <Button
                variant="text"
                className="min-h-8 px-2 py-1 text-xs text-muted"
                onClick={onDone}
              >
                Cancel
              </Button>
            )}
            <Button
              className="min-h-8 rounded-lg px-3 py-1 text-xs"
              disabled={busy || photos.preparing || empty}
              type="submit"
              aria-keyshortcuts="Meta+Enter Control+Enter"
            >
              <Send size={14} /> {parentId ? 'Reply' : 'Post'}
            </Button>
          </div>
        }
      />
      {error}
    </form>
  )
}

const timestamp = new Intl.DateTimeFormat('en-US', {
  month: 'short',
  day: 'numeric',
  hour: 'numeric',
  minute: '2-digit',
})

function Comment({ comment, replies = [] }: { comment: CardComment; replies?: CardComment[] }) {
  const { submit, board, roster, viewer, cards } = useWorkspace()
  const prerequisite = comment.blockerId && cards.find((card) => card.id === comment.blockerId)
  const { busy, run, error } = useOperation()
  const [confirm, setConfirm] = useState(false)
  const [replying, setReplying] = useState(false)
  const thread = replies.length > 0
  const deletable = can(viewer.role, 'comment.delete') && ownsComment(viewer.id, comment.memberId)
  const [expanded, setExpanded] = useState(true)
  return (
    <article className="flex items-start gap-2.5 sm:gap-3">
      <PersonTipTrigger
        tip={{ memberId: comment.memberId ?? comment.author, name: comment.author }}
        render={
          <MemberMark
            id={comment.memberId ?? comment.author}
            person={comment.memberId ? roster.members?.get(comment.memberId) : undefined}
            signature={comment.author}
          />
        }
      />
      <div className="min-w-0 flex-1">
        <header className="group flex items-start gap-2">
          <span className="min-w-0 flex-1">
            <strong
              className="block truncate text-sm font-semibold leading-5"
              title={comment.author}
            >
              {comment.author}
            </strong>
            {comment.agent && (
              <span className="inline-block max-w-full rounded bg-violet-50 px-1.5 py-0.5 text-xs font-medium text-violet-950 wrap-anywhere">
                AI via <bdi>{comment.agent}</bdi>
              </span>
            )}
            <time
              dateTime={new Date(comment.createdAt).toISOString()}
              className="block text-[11px] leading-4 text-muted sm:text-xs"
            >
              {timestamp.format(comment.createdAt)}
            </time>
          </span>
          {deletable && (
            <Button
              variant="danger"
              className="ml-auto size-7 pointer-fine:opacity-0 pointer-fine:group-hover:opacity-100 pointer-fine:group-focus-within:opacity-100"
              aria-label="Delete comment"
              onClick={() => setConfirm(true)}
            >
              <Trash size={14} />
            </Button>
          )}
        </header>
        <div className="mt-0.5">
          {prerequisite && (
            <a
              href={`/b/${board.id}?card=${prerequisite.id}`}
              target="_blank"
              rel="noopener noreferrer"
              className="mb-1 block text-xs font-semibold text-accent underline underline-offset-2 wrap-anywhere"
            >
              {prerequisite.completed ? 'Completed prerequisite' : 'Open prerequisite'} ·{' '}
              {prerequisite.title}
              <span className="sr-only"> (opens in a new tab)</span>
            </a>
          )}
          <RichContent
            value={comment.body}
            viewerId={viewer.id}
            photoUrl={(id) => photoPath(board.id, comment.cardId, id)}
          />
        </div>
        <div className="mt-1 -ml-1.5 flex flex-wrap items-center gap-1">
          <Reactions comment={comment} />
          <Button
            variant="text"
            className="min-h-7 gap-1 rounded-lg px-1.5 text-xs text-muted hover:bg-ink/5 hover:text-ink enabled:hover:no-underline"
            aria-label={`Reply to ${comment.author}`}
            aria-expanded={replying}
            onClick={() => {
              setReplying(!replying)
              setExpanded(true)
            }}
          >
            <ReplyIcon size={14} /> Reply
          </Button>
          {thread && (
            <Button
              variant="text"
              className="min-h-7 gap-1 rounded-lg px-1.5 text-xs hover:bg-accent/5 enabled:hover:no-underline"
              aria-expanded={expanded}
              onClick={() => setExpanded(!expanded)}
            >
              <ChevronDown size={13} className={expanded ? undefined : '-rotate-90'} />
              {replies.length} {replies.length === 1 ? 'reply' : 'replies'}
            </Button>
          )}
        </div>
        {deletable && confirm && (
          <div className="mt-2 flex items-center gap-3 text-xs">
            <button
              type="button"
              className="font-semibold text-danger"
              disabled={busy}
              onClick={() =>
                run(async () => {
                  await submit({ type: 'comment.delete', cardId: comment.cardId, id: comment.id })
                })
              }
            >
              Delete for everyone
            </button>
            {thread && <span>Replies will stay.</span>}
            <button type="button" onClick={() => setConfirm(false)}>
              Cancel
            </button>
          </div>
        )}
        {error}
        {replying && (
          <div className="mt-2 -ml-9 scroll-mb-4 sm:ml-0">
            <CommentForm
              cardId={comment.cardId}
              parentId={comment.id}
              onDone={() => setReplying(false)}
            />
          </div>
        )}
        {thread && (
          <div
            hidden={!expanded}
            className="mt-3 -ml-6 space-y-4 border-l border-line pl-3 sm:-ml-7 sm:pl-6"
          >
            {replies.map((reply) => (
              <Comment comment={reply} key={reply.id} />
            ))}
          </div>
        )}
      </div>
    </article>
  )
}

// One row per comment: existing reactions as chips, plus a picker that only
// opens when asked. A chip toggles the person's own reaction, and the server
// moves it when they pick a different emoji, keeping one reaction per person.
function Reactions({ comment }: { comment: CardComment }) {
  const { submit, notify, viewer } = useWorkspace()
  const [open, setOpen] = useState(false)
  const mine = comment.reactions.find((entry) => entry.memberId === viewer.id)?.emoji
  const counts = new Map<(typeof reactions)[number], string[]>()
  for (const { emoji, author, memberId } of comment.reactions) {
    const authors = counts.get(emoji) ?? []
    authors.push(memberId === viewer.id ? `${viewer.name} (you)` : author)
    counts.set(emoji, authors)
  }

  async function toggle(emoji: (typeof reactions)[number], on: boolean) {
    setOpen(false)
    try {
      await submit({
        type: 'comment.react',
        cardId: comment.cardId,
        id: comment.id,
        emoji,
        on,
      })
    } catch (error) {
      notify(errorText(error))
    }
  }

  return (
    <>
      {[...counts.entries()].map(([emoji, authors]) => (
        <button
          key={emoji}
          type="button"
          aria-label={`${emoji} ${authors.length}`}
          title={authors.join(', ')}
          aria-pressed={mine === emoji}
          className="flex h-7 items-center gap-1.5 rounded-lg border border-line bg-white px-2 text-xs font-semibold hover:border-accent/40 aria-pressed:border-accent/40 aria-pressed:bg-accent/5 aria-pressed:text-accent"
          onClick={() => void toggle(emoji, mine !== emoji)}
        >
          <span aria-hidden="true" className="text-sm">
            {emoji}
          </span>
          {authors.length}
        </button>
      ))}
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger
          aria-label="React to comment"
          title="Add reaction"
          className="grid size-7 place-items-center rounded-lg text-muted hover:bg-ink/5 hover:text-ink aria-expanded:bg-accent/10 aria-expanded:text-accent"
        >
          <AddReaction size={16} />
        </PopoverTrigger>
        <PopoverContent
          side="top"
          sideOffset={4}
          aria-label="Add reaction"
          className="z-30 flex gap-0.5 rounded-2xl border border-line bg-white p-1 shadow-panel"
        >
          {reactions.map((emoji) => (
            <button
              key={emoji}
              type="button"
              aria-label={`React with ${emoji}`}
              aria-pressed={mine === emoji}
              className="grid size-9 place-items-center rounded-xl text-lg hover:bg-soft aria-pressed:bg-accent/10"
              onClick={() => void toggle(emoji, mine !== emoji)}
            >
              {emoji}
            </button>
          ))}
        </PopoverContent>
      </Popover>
    </>
  )
}

export function Discussion({
  card,
  openComments,
}: {
  card: Card
  openComments?: 'read' | 'write'
}) {
  const [page, setPage] = useState<CommentPage>()
  const oldest = useRef<number | undefined>(undefined)
  const feed = useRef<HTMLElement>(null)
  useEffect(() => {
    if (openComments === 'read') feed.current?.focus({ preventScroll: true })
  }, [openComments])
  const [problem, setProblem] = useState('')
  const [retry, setRetry] = useState(0)
  const { run, busy, error } = useOperation()
  const { boardId, id, commentsRevision, commentCount } = card

  useEffect(() => {
    let active = true
    if (retry > 0) setProblem('')
    if (!commentsRevision) {
      setPage({ items: [], more: false })
      return
    }
    // Fetch through the oldest expanded comment before replacing anything.
    // A new message can push an open reply across a page boundary. Keeping
    // keyed comments mounted preserves their editors, focus and photo drafts.
    async function refresh() {
      let result = await api.comments(boardId, id)
      const items = [...result.items]
      while (active && result.more && oldest.current !== undefined) {
        const cursor = items.at(-1)?.revision
        if (!cursor || cursor <= oldest.current) break
        result = await api.comments(boardId, id, cursor)
        items.push(...result.items)
      }
      if (!active) return
      oldest.current ??= items.at(-1)?.revision
      setProblem('')
      setPage({ items, more: result.more })
    }
    void refresh().catch((cause) => {
      if (active) setProblem(errorText(cause))
    })
    return () => {
      active = false
    }
  }, [boardId, id, commentsRevision, retry])

  // One level of threading: replies collect under their root and read oldest
  // first, while roots stay newest first. A reply whose root has scrolled onto
  // an earlier page stands on its own rather than disappearing.
  const items = page?.items ?? []
  const { roster } = useWorkspace()
  useResolveMembers(
    roster.members,
    roster.refresh,
    items.map((item) => item.memberId),
  )
  const present = new Set(items.map((comment) => comment.id))
  const roots: CardComment[] = []
  const threads = new Map<string, CardComment[]>()
  for (const comment of items) {
    const parent = comment.parentId && present.has(comment.parentId) ? comment.parentId : null
    if (!parent) {
      roots.push(comment)
      continue
    }
    const list = threads.get(parent) ?? []
    list.push(comment)
    threads.set(parent, list)
  }
  for (const list of threads.values()) list.sort((a, b) => a.revision - b.revision)

  async function loadMore() {
    if (!page) return
    const previous = await api.comments(boardId, id, page.items.at(-1)?.revision)
    oldest.current = previous.items.at(-1)?.revision ?? oldest.current
    setPage((current) =>
      current !== page
        ? current
        : {
            items: [...page.items, ...previous.items],
            more: previous.more,
          },
    )
  }

  return (
    <aside aria-label="Comments" className="flex h-full min-h-0 flex-col bg-soft">
      <h3 className="hidden shrink-0 items-center gap-2 px-6 pt-1 pb-3 text-base font-[660] tracking-tight sheet:flex">
        <Message size={17} className="text-muted" /> Comments
        <span className="comment-count font-sans">{commentCount}</span>
      </h3>
      <h3 className="line-clamp-2 shrink-0 px-4 pt-3 font-display text-base font-semibold tracking-tight wrap-anywhere sheet:hidden">
        {card.title}
      </h3>
      {/* Top padding leaves room for the editor's focus ring; flush would clip it. */}
      <div className="max-h-[55%] shrink-0 overflow-y-auto overscroll-contain px-4 py-3 sm:px-6 sheet:pt-1.5">
        <CommentForm
          cardId={id}
          focusOnMount={openComments === 'write'}
          onDone={() => {
            // The posted comment is on the server, and the board snapshot the
            // page holds may not have caught up yet, so read the thread again
            // rather than trusting a local copy of what was just sent.
            feed.current?.scrollTo({ top: 0 })
            setRetry((count) => count + 1)
          }}
        />
      </div>
      <section
        ref={feed}
        tabIndex={-1}
        aria-label="Discussion"
        className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pt-2 pb-5 [scrollbar-width:thin] focus-visible:-outline-offset-2 sm:px-6"
      >
        {problem ? (
          <p className="text-xs text-danger" role="alert">
            {problem}{' '}
            <Button variant="text" onClick={() => setRetry(retry + 1)}>
              Retry
            </Button>
          </p>
        ) : page?.items.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center gap-3 text-sm text-muted">
            <span className="grid size-11 place-items-center rounded-full bg-white text-muted">
              <Message size={21} />
            </span>
            <p>No comments yet.</p>
          </div>
        ) : !page ? (
          <p className="text-xs text-muted">Loading comments…</p>
        ) : null}
        <div className="space-y-5">
          {roots.map((comment) => (
            <Comment comment={comment} key={comment.id} replies={threads.get(comment.id) ?? []} />
          ))}
        </div>
        {page?.more && (
          <Button variant="text" disabled={busy} onClick={() => run(loadMore)}>
            Show earlier comments
          </Button>
        )}
        {error}
      </section>
    </aside>
  )
}
