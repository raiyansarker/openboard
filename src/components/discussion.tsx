import { useEffect, useState } from 'react'
import { api, errorText } from '../client/api'
import { localProfile } from '../client/use-board'
import { usePhotos } from '../client/use-photos'
import { useWorkspace } from '../client/workspace'
import type { Card, CardComment, CommentPage } from '../domain/model'
import { reactions } from '../domain/model'
import { fromPlainText, hasContent, photoPath } from '../domain/rich-text'
import { Message, Reply as ReplyIcon, Send, Trash } from './icons'
import { useOperation } from './primitives'
import { RichContent, RichEditor } from './rich-editor'
import { Button } from './ui'

const displayName = 'openboard:comment-name'

function CommentForm({
  cardId,
  parentId,
  onDone,
}: {
  cardId: string
  parentId?: string
  onDone?: () => void
}) {
  const { submit, board } = useWorkspace()
  const photos = usePhotos(board.id, cardId)
  const { busy, error, run } = useOperation()
  // Comments and replies sign with the same person the avatars show, so a
  // reply does not quietly become "Guest" while the thread reads otherwise.
  const [name, setName] = useState(() => {
    try {
      return localStorage.getItem(displayName) || localProfile().name
    } catch {
      return localProfile().name
    }
  })
  const [body, setBody] = useState(() => fromPlainText(''))
  const [key, setKey] = useState(0)
  const empty = !hasContent(body)
  return (
    <form
      className="space-y-2"
      onSubmit={(event) => {
        event.preventDefault()
        if (empty || busy || photos.preparing) return
        void run(async () => {
          const author = name.trim() || 'Guest'
          await submit(
            { type: 'comment.create', cardId, body, author, parentId },
            photos.uploads(body),
          )
          try {
            localStorage.setItem(displayName, name.trim())
          } catch {
            /* Private browsing */
          }
          setBody(fromPlainText(''))
          photos.reset()
          setKey((k) => k + 1)
          onDone?.()
        })
      }}
    >
      <RichEditor
        key={key}
        compact
        photos={photos}
        initial={body}
        onChange={setBody}
        label={parentId ? 'Reply' : 'Comment'}
        placeholder={parentId ? 'Write a reply…' : 'Write a comment…'}
      />
      <div className="flex items-center gap-2">
        {!parentId && (
          <input
            className="min-h-8 rounded-lg bg-transparent py-1.5 text-xs md:text-xs"
            value={name}
            onChange={(e) => setName(e.target.value)}
            maxLength={36}
            aria-label="Comment name"
            placeholder="Guest"
            title="Name shown on your comment"
          />
        )}
        <Button
          className="min-h-8 px-3 py-1 text-xs"
          disabled={busy || photos.preparing || empty}
          type="submit"
        >
          <Send size={13} /> {parentId ? 'Reply' : 'Post'}
        </Button>
        {parentId && (
          <Button variant="text" className="min-h-8 px-2 py-1 text-xs" onClick={onDone}>
            Cancel
          </Button>
        )}
      </div>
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
  const { submit, board } = useWorkspace()
  const { busy, run, error } = useOperation()
  const [confirm, setConfirm] = useState(false)
  const [replying, setReplying] = useState(false)
  const thread = replies.length > 0
  return (
    <article className="group flex items-start gap-2.5">
      <span
        aria-hidden="true"
        className="grid size-7 shrink-0 place-items-center rounded-full bg-violet-100 text-xs font-bold text-violet-800"
      >
        {Array.from(comment.author)[0]?.toUpperCase()}
      </span>
      <div className="min-w-0 flex-1">
        <header className="mb-1 flex min-h-7 items-center gap-2">
          <strong className="truncate text-[13px] font-semibold" title={comment.author}>
            {comment.author}
          </strong>
          <time
            dateTime={new Date(comment.createdAt).toISOString()}
            className="shrink-0 text-[11px] text-muted"
          >
            {timestamp.format(comment.createdAt)}
          </time>
          <Button
            variant="icon"
            className="ml-auto size-6 opacity-70 hover:text-danger md:opacity-0 md:group-hover:opacity-100 md:group-focus-within:opacity-100"
            aria-label="Delete comment"
            onClick={() => setConfirm(true)}
          >
            <Trash size={13} />
          </Button>
        </header>
        <div className="rounded-xl border border-line/80 bg-white px-3 py-2.5">
          <RichContent
            value={comment.body}
            photoUrl={(id) => photoPath(board.id, comment.cardId, id)}
          />
        </div>
        <div className="mt-1.5 flex items-center gap-2">
          <Reactions comment={comment} />
          {!comment.parentId && (
            <Button
              variant="text"
              className="h-6 gap-1 px-1.5 text-[11px] text-muted hover:text-ink"
              aria-label={`Reply to ${comment.author}`}
              aria-expanded={replying}
              onClick={() => setReplying(!replying)}
            >
              <ReplyIcon size={12} /> Reply
            </Button>
          )}
        </div>
        {replying && (
          <div className="mt-2 rounded-xl border border-line/80 bg-white p-2.5">
            <CommentForm
              cardId={comment.cardId}
              parentId={comment.id}
              onDone={() => setReplying(false)}
            />
          </div>
        )}
        {replies.length > 0 && (
          <div className="mt-3 space-y-3 border-l border-line pl-3">
            {replies.map((reply) => (
              <Comment comment={reply} key={reply.id} />
            ))}
          </div>
        )}
        {confirm && (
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
              {thread ? 'Delete the thread' : 'Delete for everyone'}
            </button>
            <button type="button" onClick={() => setConfirm(false)}>
              Cancel
            </button>
          </div>
        )}
        {error}
      </div>
    </article>
  )
}

// One row per comment: existing reactions as chips, plus a picker that only
// opens when asked. A chip toggles the person's own reaction.
function Reactions({ comment }: { comment: CardComment }) {
  const { submit, notify } = useWorkspace()
  const [open, setOpen] = useState(false)
  const me = localProfile().name
  const counts = new Map<string, { count: number; mine: boolean }>()
  for (const reaction of comment.reactions) {
    const entry = counts.get(reaction.emoji) ?? { count: 0, mine: false }
    entry.count += 1
    if (reaction.author === me) entry.mine = true
    counts.set(reaction.emoji, entry)
  }

  async function toggle(emoji: (typeof reactions)[number], on: boolean) {
    setOpen(false)
    try {
      await submit({
        type: 'comment.react',
        cardId: comment.cardId,
        id: comment.id,
        emoji,
        author: me,
        on,
      })
    } catch (error) {
      notify(errorText(error))
    }
  }

  return (
    <div className="mt-1.5 flex flex-wrap items-center gap-1">
      {[...counts.entries()].map(([emoji, entry]) => (
        <button
          key={emoji}
          type="button"
          aria-label={`${emoji} ${entry.count}`}
          aria-pressed={entry.mine}
          className="flex h-6 items-center gap-1 rounded-full border border-line bg-white px-2 text-[11px] font-semibold aria-pressed:border-accent/40 aria-pressed:bg-accent/5 aria-pressed:text-accent"
          onClick={() => void toggle(emoji as (typeof reactions)[number], !entry.mine)}
        >
          <span aria-hidden="true">{emoji}</span>
          {entry.count}
        </button>
      ))}
      <div className="relative">
        <button
          type="button"
          aria-label="React to comment"
          aria-expanded={open}
          className="grid size-6 place-items-center rounded-full border border-dashed border-line text-muted hover:border-ink/30 hover:text-ink"
          onClick={() => setOpen(!open)}
        >
          +
        </button>
        {open && (
          <div className="absolute bottom-7 left-0 z-10 flex gap-0.5 rounded-full border border-line bg-white p-1 shadow-panel">
            {reactions.map((emoji) => (
              <button
                key={emoji}
                type="button"
                aria-label={`React with ${emoji}`}
                className="grid size-7 place-items-center rounded-full text-sm hover:bg-soft"
                onClick={() => void toggle(emoji, !counts.get(emoji)?.mine)}
              >
                {emoji}
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}

export function Discussion({ card }: { card: Card }) {
  const [page, setPage] = useState<CommentPage>()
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
    api
      .comments(boardId, id)
      .then((result) => {
        if (active) setPage(result)
      })
      .catch((cause) => {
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
    <aside
      aria-label="Comments"
      className="flex h-full min-h-0 flex-col gap-4 bg-soft/90 p-4 md:p-5"
    >
      <h3 className="flex h-6 items-center gap-2 text-sm font-semibold">
        <Message size={16} /> Comments
        <span className="text-xs text-muted">{commentCount}</span>
      </h3>
      <CommentForm cardId={id} />
      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain [scrollbar-width:thin]">
        {problem ? (
          <p className="text-xs text-danger" role="alert">
            {problem}{' '}
            <Button variant="text" onClick={() => setRetry(retry + 1)}>
              Retry
            </Button>
          </p>
        ) : page?.items.length === 0 ? (
          <p className="border-t border-line pt-4 text-center text-[13px] text-muted">
            No comments yet.
          </p>
        ) : !page ? (
          <p className="text-xs text-muted">Loading comments…</p>
        ) : null}
        {roots.map((comment) => (
          <Comment comment={comment} key={comment.id} replies={threads.get(comment.id) ?? []} />
        ))}
        {page?.more && (
          <Button variant="text" disabled={busy} onClick={() => run(loadMore)}>
            Show earlier comments
          </Button>
        )}
        {error}
      </div>
    </aside>
  )
}
