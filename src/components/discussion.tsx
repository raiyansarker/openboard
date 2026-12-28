import { useEffect, useState } from 'react'
import { api, errorText } from '../client/api'
import { usePhotos } from '../client/use-photos'
import { useWorkspace } from '../client/workspace'
import type { Card, CardComment, CommentPage } from '../domain/model'
import { fromPlainText, hasContent, photoPath } from '../domain/rich-text'
import { Message, Send, Trash } from './icons'
import { useOperation } from './primitives'
import { RichContent, RichEditor } from './rich-editor'
import { Button } from './ui'

const displayName = 'openboard:comment-name'

function CommentForm({ cardId }: { cardId: string }) {
  const { submit, board } = useWorkspace()
  const photos = usePhotos(board.id, cardId)
  const { busy, error, run } = useOperation()
  const [name, setName] = useState(() => {
    try {
      return localStorage.getItem(displayName) ?? ''
    } catch {
      return ''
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
          await submit({ type: 'comment.create', cardId, body, author }, photos.uploads(body))
          try {
            localStorage.setItem(displayName, name.trim())
          } catch {
            /* Private browsing */
          }
          setBody(fromPlainText(''))
          photos.reset()
          setKey((k) => k + 1)
        })
      }}
    >
      <RichEditor
        key={key}
        compact
        photos={photos}
        initial={body}
        onChange={setBody}
        label="Comment"
        placeholder="Write a comment…"
      />
      <div className="flex items-center gap-2">
        <input
          className="min-h-8 rounded-lg bg-transparent py-1.5 text-xs md:text-xs"
          value={name}
          onChange={(e) => setName(e.target.value)}
          maxLength={36}
          aria-label="Comment name"
          placeholder="Guest"
          title="Name shown on your comment"
        />
        <Button
          className="min-h-8 px-3 py-1 text-xs"
          disabled={busy || photos.preparing || empty}
          type="submit"
        >
          <Send size={13} /> Post
        </Button>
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

function Comment({ comment }: { comment: CardComment }) {
  const { submit, board } = useWorkspace()
  const { busy, run, error } = useOperation()
  const [confirm, setConfirm] = useState(false)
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
              Delete for everyone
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
        {page?.items.map((comment) => (
          <Comment comment={comment} key={comment.id} />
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
