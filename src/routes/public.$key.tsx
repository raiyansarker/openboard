import { createFileRoute, notFound, useRouter } from '@tanstack/react-router'
import { useEffect, useState } from 'react'
import { dueLabel, useToday } from '../client/dates'
import { boardSurface, coverOf, listStyle } from '../components/board-design'
import { CardFace } from '../components/card-face'
import { Check, Eye, Globe } from '../components/icons'
import { ListMark, Modal, Tag } from '../components/primitives'
import { RichContent } from '../components/rich-editor'
import { Button, CenterPage } from '../components/ui'
import { id } from '../domain/commands'
import { publicBoard, publicComments } from '../server/public-board'

export const Route = createFileRoute('/public/$key')({
  loader: async ({ params }) => {
    if (!id.safeParse(params.key).success) throw notFound()
    const snapshot = await publicBoard({ data: params.key })
    if (!snapshot) throw notFound()
    return snapshot
  },
  headers: () => ({
    'Cache-Control': 'no-store',
    'Referrer-Policy': 'no-referrer',
    'X-Robots-Tag': 'noindex, nofollow',
  }),
  head: ({ loaderData }) => ({
    meta: [
      { title: loaderData ? `${loaderData.board.title} · OpenBoard` : 'OpenBoard' },
      { name: 'robots', content: 'noindex, nofollow' },
      { name: 'referrer', content: 'no-referrer' },
    ],
  }),
  notFoundComponent: () => (
    <CenterPage>
      <h1>Board unavailable</h1>
      <p>This public link is invalid or has been turned off.</p>
    </CenterPage>
  ),
  component: PublicView,
})

type PublicCard = NonNullable<Awaited<ReturnType<typeof publicBoard>>>['items'][number]
type Comments = Awaited<ReturnType<typeof publicComments>>

function PublicView() {
  const { key } = Route.useParams()
  const { board, columns, items } = Route.useLoaderData()
  const [selected, select] = useState<string>()
  const today = useToday()
  const router = useRouter()
  useEffect(() => {
    const refresh = () => {
      if (!document.hidden) void router.invalidate()
    }
    const timer = setInterval(refresh, 30000)
    document.addEventListener('visibilitychange', refresh)
    window.addEventListener('pageshow', refresh)
    return () => {
      clearInterval(timer)
      document.removeEventListener('visibilitychange', refresh)
      window.removeEventListener('pageshow', refresh)
    }
  }, [router])
  const photo = (file: string) => `/public-media/${key}/${file}`
  const picture = board.coverVersion ? photo('cover') : `/covers/${coverOf(board)}.svg`
  const groups = new Map<string, PublicCard[]>(columns.map((list) => [list.id, []]))
  for (const card of items) groups.get(card.listId)?.push(card)
  const current = items.find((card) => card.id === selected)
  return (
    <main
      className="flex h-dvh flex-col font-account text-ink"
      style={boardSurface(board.pattern, board.tone, picture)}
    >
      <header className="flex items-center gap-3 px-4 py-4 sm:px-7 sm:py-5">
        <img
          src={picture}
          className="h-10 w-14 shrink-0 rounded-xl object-cover shadow-card"
          alt=""
        />
        <div className="min-w-0 flex-1">
          <p className="flex items-center gap-1 text-xs font-medium text-muted">
            <Globe size={13} /> Public board
          </p>
          <h1
            className="truncate text-lg font-semibold tracking-tight sm:text-xl"
            title={board.title}
          >
            {board.title}
          </h1>
        </div>
        <span className="flex shrink-0 items-center gap-1.5 rounded-full bg-white/85 px-3 py-2 text-xs font-semibold shadow-card">
          <Eye size={15} />
          View only
        </span>
      </header>
      <div className="flex min-h-0 flex-1 snap-x gap-4 overflow-x-auto scroll-px-4 px-4 pb-4 sm:scroll-px-7 sm:px-7">
        {columns.length === 0 && (
          <p className="m-auto rounded-xl bg-white/85 px-5 py-4 text-sm text-muted">No lists yet</p>
        )}
        {columns.map((list, index) => {
          const cards = groups.get(list.id) ?? []
          return (
            <section
              key={list.id}
              aria-label={list.title}
              style={listStyle(list)}
              className="flex w-[82vw] min-w-0 flex-none snap-start flex-col sm:w-auto sm:max-w-80 sm:flex-[1_0_17rem]"
            >
              <header className="list-heading mb-2.5 flex h-10 shrink-0 items-center gap-2 rounded-[14px] px-3 shadow-card ring-1 ring-ink/5">
                <ListMark
                  color={list.color}
                  icon={list.icon}
                  stage={{ index, count: columns.length }}
                />
                <h2 className="flex-1 truncate text-sm font-semibold" title={list.title}>
                  {list.title}
                </h2>
                <span className="rounded-full bg-white/80 px-2 text-xs/5 font-semibold text-muted">
                  {cards.length}
                </span>
              </header>
              <div className="-mx-1 space-y-2.5 overflow-y-auto px-1 pt-0.5 pb-4">
                {cards.map((card) => (
                  <article
                    key={card.id}
                    className="relative rounded-[14px] bg-white shadow-card ring-1 ring-ink/5 transition-shadow hover:shadow-float hover:ring-ink/20"
                  >
                    <CardFace card={card} photoUrl={photo} today={today} />
                    <button
                      type="button"
                      aria-label={card.title}
                      className="absolute inset-0 cursor-pointer rounded-[14px] focus-visible:outline-accent"
                      onClick={() => select(card.id)}
                    />
                  </article>
                ))}
              </div>
            </section>
          )
        })}
      </div>
      {current && (
        <Modal title="Card details" className="max-w-xl" onDismiss={() => select(undefined)}>
          <div className="space-y-4 text-sm wrap-anywhere">
            {(current.photoCover || current.cover) && (
              <img
                className="max-h-64 w-full rounded-xl object-contain"
                alt=""
                src={
                  current.photoCover ? photo(current.photoCover) : `/covers/${current.cover}.svg`
                }
              />
            )}
            <h2 className="whitespace-pre-wrap text-xl font-semibold">{current.title}</h2>
            <div className="flex flex-wrap items-center gap-2 text-xs text-muted">
              {current.completed && (
                <span className="flex items-center gap-1 text-success">
                  <Check />
                  Completed
                </span>
              )}
              {current.dueDate && <span>Due {dueLabel(current.dueDate, today)}</span>}
              {current.labels.map((label) => (
                <Tag key={label.name} label={label} />
              ))}
            </div>
            {current.descriptionDoc ? (
              <RichContent value={current.descriptionDoc} photoUrl={photo} />
            ) : (
              <p className="whitespace-pre-wrap">{current.description}</p>
            )}
            {current.checklist.length > 0 && (
              <ul className="space-y-2">
                {current.checklist.map((item) => (
                  <li key={item.id} className="flex items-start gap-2">
                    <span className="grid size-4 shrink-0 place-items-center rounded border border-line">
                      {item.done && <Check size={13} />}
                    </span>
                    <span className={item.done ? 'text-muted line-through' : ''}>{item.text}</span>
                  </li>
                ))}
              </ul>
            )}
            {current.commentCount > 0 && (
              <Discussion key={current.commentsRevision} card={current} link={key} photo={photo} />
            )}
          </div>
        </Modal>
      )}
    </main>
  )
}

function Discussion({
  card,
  link,
  photo,
}: {
  card: PublicCard
  link: string
  photo: (id: string) => string
}) {
  const [rows, setRows] = useState<Comments>([])
  const [before, setBefore] = useState<number>()
  const [loading, setLoading] = useState(true)
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    let active = true
    setLoading(true)
    publicComments({ data: { key: link, cardId: card.id, before } })
      .then((page) => {
        if (!active) return
        setRows((previous) => [...previous, ...page])
        setLoading(false)
      })
      .catch(() => {
        if (active) setFailed(true)
      })
    return () => {
      active = false
    }
  }, [link, card.id, before])
  const authors = new Map(rows.map((row) => [row.id, row.author]))
  return (
    <section className="space-y-3 border-t border-line pt-4">
      <h3 className="font-semibold">Comments · {card.commentCount}</h3>
      {rows.map((row) => (
        <article key={row.id} className="space-y-1">
          <p className="text-xs font-semibold">
            {row.author}{' '}
            {row.parentId && (
              <span className="font-normal text-muted">
                {' '}
                · Reply {authors.has(row.parentId) && `to ${authors.get(row.parentId)}`}
              </span>
            )}
          </p>
          <RichContent value={row.body} photoUrl={photo} />
        </article>
      ))}
      {failed ? (
        <p role="alert">Couldn’t load comments. Refresh the page to try again.</p>
      ) : loading ? (
        <p role="status">Loading comments…</p>
      ) : (
        rows.length > 0 &&
        rows.length < card.commentCount && (
          <Button variant="text" onClick={() => setBefore(rows.at(-1)?.revision)}>
            Older comments
          </Button>
        )
      )}
    </section>
  )
}
