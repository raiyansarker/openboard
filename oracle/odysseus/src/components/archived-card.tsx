import { cardAssignees } from '../domain/model'
import { useEffect, useState } from 'react'
import { api } from '../client/api'
import type { Roster } from '../client/use-board-roster'
import type { BoardList, Card, CommentPage } from '../domain/model'
import { photoPath } from '../domain/rich-text'
import { MemberMark } from './card-face'
import { LinkedText } from './compact-links'
import { AlignLeft, Archive, Check, Message, Reply } from './icons'
import { CardHeader, CardBody, DiscussionHeading } from './card-sheet'
import { Modal, Tag, useOperation } from './primitives'
import { RichContent } from './rich-editor'
import { Button } from './ui'

export const archiveDate = new Intl.DateTimeFormat(undefined, {
  month: 'short',
  day: 'numeric',
  year: 'numeric',
})
const timestamp = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' })

export function ArchivedCard({
  card,
  lists,
  siblings,
  browse,
  roster,
  close,
  restore,
}: {
  card: Card
  lists: BoardList[]
  siblings: Card[]
  browse: (card: Card) => void
  roster: Roster
  close: () => void
  restore: () => Promise<void>
}) {
  const { busy, run, error } = useOperation()
  const [comments, setComments] = useState(false)
  const index = siblings.indexOf(card)
  const step = (delta: number) => {
    const next = siblings[index + delta]
    if (next && !busy) browse(next)
  }
  const photo = (id: string) => photoPath(card.boardId, card.id, id)
  return (
    <Modal
      title="Card details"
      wide
      onDismiss={() => {
        if (!busy) close()
      }}
    >
      <div
        className="flex h-full min-h-0 flex-col bg-soft outline-none"
        tabIndex={-1}
        role="group"
        aria-label="Archived card"
        data-focus
        onKeyDown={(event) => {
          if (event.defaultPrevented || event.altKey || event.metaKey || event.ctrlKey) return
          if (event.key === 'ArrowLeft') step(-1)
          if (event.key === 'ArrowRight') step(1)
        }}
      >
        <CardHeader
          card={card}
          lists={lists}
          siblings={siblings}
          index={index}
          browse={step}
          locked={busy}
          comments={comments}
          setComments={setComments}
        >
          <span className="ml-auto flex shrink-0 items-center gap-1.5 text-xs font-medium text-muted">
            <Archive />
            <span className="hidden sm:inline">Archived</span>
          </span>
        </CardHeader>
        <div className="grid min-h-0 flex-1 grid-rows-1 text-sm leading-6 wrap-anywhere sheet:grid-cols-[minmax(0,1fr)_41%]">
          <div
            data-hidden={comments}
            className="flex min-h-0 min-w-0 flex-col max-sheet:data-[hidden=true]:hidden"
          >
            <CardBody
              key={card.id}
              photo={card.photoCover ? photo(card.photoCover) : ''}
              cover={card.cover}
            >
              <div>
                <div className="flex items-start gap-2">
                  <input
                    className="mt-2 size-5 rounded-full border-stone-400 checked:border-success checked:bg-success disabled:opacity-100"
                    aria-label="Complete card"
                    type="checkbox"
                    checked={card.completed}
                    disabled
                  />
                  <h2 className="px-1 py-0.5 font-account text-xl/7 font-[680] tracking-tight sm:text-[25px]/8">
                    {card.title}
                  </h2>
                </div>
                <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2 text-[13px] text-muted">
                  {card.completed && (
                    <span className="text-success">
                      Completed {card.completedAt != null && archiveDate.format(card.completedAt)}
                    </span>
                  )}
                  {card.dueDate && (
                    <span>Due {archiveDate.format(new Date(card.dueDate + 'T00:00:00'))}</span>
                  )}
                  {cardAssignees(card).map((assigneeId) => (
                    <span key={assigneeId} className="flex items-center gap-2">
                      <MemberMark id={assigneeId} person={roster.members?.get(assigneeId)} />
                      {roster.name(assigneeId)}
                    </span>
                  ))}
                  {card.labels.map((label) => (
                    <Tag key={label.name} label={label} />
                  ))}
                </div>
              </div>
              {(card.descriptionDoc || card.description) && (
                <section>
                  <h3 className="mb-2 flex items-center gap-2 font-semibold">
                    <AlignLeft className="text-muted" />
                    Description
                  </h3>
                  {card.descriptionDoc ? (
                    <RichContent value={card.descriptionDoc} photoUrl={photo} />
                  ) : (
                    <p className="whitespace-pre-wrap">
                      <LinkedText text={card.description} />
                    </p>
                  )}
                </section>
              )}
              {card.checklist.length > 0 && (
                <section>
                  <h3 className="mb-2 flex items-center gap-2 font-semibold">
                    Checklist{' '}
                    <span className="text-xs font-medium text-muted">
                      {card.checklist.filter((item) => item.done).length}/{card.checklist.length}
                    </span>
                  </h3>
                  <ul className="space-y-1.5">
                    {card.checklist.map((item) => (
                      <li className="flex items-start gap-2.5" key={item.id}>
                        <span
                          className={`mt-1 grid size-4 shrink-0 place-items-center rounded ${item.done ? 'bg-success text-white' : 'border border-line'}`}
                        >
                          <span className="sr-only">{item.done ? 'Done' : 'Open'}</span>
                          {item.done && <Check size={13} />}
                        </span>
                        <span className={item.done ? 'text-muted line-through' : ''}>
                          {item.text}
                        </span>
                      </li>
                    ))}
                  </ul>
                </section>
              )}
            </CardBody>
            {error && <div className="px-4">{error}</div>}
            <footer className="flex shrink-0 items-center justify-between gap-2 px-4 py-3">
              <span className="text-xs text-muted">
                Archived {archiveDate.format(card.archivedAt)}
              </span>
              <Button disabled={busy} onClick={() => run(restore)}>
                <Reply />
                Restore card
              </Button>
            </footer>
          </div>
          <aside
            aria-label="Comments"
            data-hidden={!comments}
            className="flex min-h-0 min-w-0 flex-col bg-soft max-sheet:data-[hidden=true]:hidden"
          >
            <DiscussionHeading card={card} />
            {card.commentCount > 0 ? (
              <Discussion key={card.id + ':' + card.commentsRevision} card={card} photo={photo} />
            ) : (
              <div className="m-auto flex flex-col items-center gap-3 text-muted">
                <span className="grid size-11 place-items-center rounded-full bg-white">
                  <Message size={21} />
                </span>
                No comments yet.
              </div>
            )}
          </aside>
        </div>
      </div>
    </Modal>
  )
}

function Discussion({ card, photo }: { card: Card; photo: (id: string) => string }) {
  const [page, setPage] = useState<CommentPage>({ items: [], more: false })
  const [cursor, setCursor] = useState<{ before?: number }>({})
  const [state, setState] = useState<'loading' | 'ready' | 'error'>('loading')
  useEffect(() => {
    let active = true
    setState('loading')
    api
      .comments(card.boardId, card.id, cursor.before)
      .then((next) => {
        if (!active) return
        setPage((previous) => ({ items: [...previous.items, ...next.items], more: next.more }))
        setState('ready')
      })
      .catch(() => {
        if (active) setState('error')
      })
    return () => {
      active = false
    }
  }, [card.boardId, card.id, cursor])
  const authors = new Map(page.items.map((row) => [row.id, row.author]))
  return (
    <section
      aria-label="Discussion"
      className="min-h-0 flex-1 space-y-5 overflow-y-auto overscroll-contain px-4 pt-2 pb-5 sm:px-6"
    >
      {page.items.map((row) => (
        <div key={row.id}>
          <p className="mb-1 flex flex-wrap items-center gap-x-2 text-xs text-muted">
            <strong className="text-ink">{row.author}</strong>
            {row.parentId && (
              <span>
                {authors.has(row.parentId) ? `Reply to ${authors.get(row.parentId)}` : 'Reply'}
              </span>
            )}
            {timestamp.format(row.createdAt)}
          </p>
          <RichContent value={row.body} photoUrl={photo} />
          {row.reactions.map((reaction) => (
            <span
              className="mr-2 text-xs text-muted"
              key={reaction.emoji + (reaction.memberId ?? reaction.author)}
            >
              {reaction.emoji} {reaction.author}
            </span>
          ))}
        </div>
      ))}
      {state === 'error' ? (
        <p role="alert">
          Couldn’t load comments.{' '}
          <Button variant="text" onClick={() => setCursor({ ...cursor })}>
            Retry
          </Button>
        </p>
      ) : state === 'loading' ? (
        <p role="status">Loading comments…</p>
      ) : (
        page.more && (
          <Button variant="text" onClick={() => setCursor({ before: page.items.at(-1)?.revision })}>
            Older comments
          </Button>
        )
      )}
    </section>
  )
}
