import { createFileRoute, Link, notFound, useRouteContext } from '@tanstack/react-router'
import { useState } from 'react'
import { useBoard } from '../client/use-board'
import { ArchivedCard, archiveDate } from '../components/archived-card'
import { linkedCard } from '../domain/board-path'
import { BoardSwitch, BoardUnavailable } from '../components/board-access'
import { BoardMark } from '../components/boards'
import { Dropdown } from '../components/dropdown'
import { Archive, ArrowLeft, Reply } from '../components/icons'
import { ListMark, Modal, useOperation } from '../components/primitives'
import { Button, SearchInput } from '../components/ui'
import { CardFace } from '../components/card-face'
import type { Card, Snapshot } from '../domain/model'
import { boardSnapshot } from '../server/queries'

export const Route = createFileRoute('/b/$boardId_/archive')({
  validateSearch: (search): { card?: string } => ({ card: linkedCard(search.card) }),
  shouldReload: ({ cause }) => cause !== 'stay',
  loader: async ({ params }) => {
    const state = await boardSnapshot({ data: params.boardId })
    if (!state) throw notFound()
    return state
  },
  head: ({ loaderData }) => ({
    meta: [
      {
        title:
          loaderData && 'board' in loaderData
            ? `Archive · ${loaderData.board.title} · Open Board`
            : 'Archive · Open Board',
      },
    ],
  }),
  component: ArchiveRoute,
})

function ArchiveRoute() {
  const initial = Route.useLoaderData()
  if ('switchTo' in initial) return <BoardSwitch organization={initial.switchTo} />
  return <BoardArchive key={initial.board.id} initial={initial} />
}

function BoardArchive({ initial }: { initial: Snapshot }) {
  const { viewer } = useRouteContext({ from: '__root__' })
  const { board, cards, lists, submit, end, roster } = useBoard(initial, viewer)
  const { card: cardId } = Route.useSearch()
  const navigate = Route.useNavigate()
  const clearSelection = () => navigate({ search: {}, replace: true, resetScroll: false })
  const [query, setQuery] = useState('')
  const [listId, setListId] = useState('')
  const [restored, setRestored] = useState('')
  const [confirmation, setConfirmation] = useState<{ count: number; revision: number }>()
  const { busy, run, error } = useOperation()
  if (end) return <BoardUnavailable reason={end} />
  const byId = new Map(lists.map((list) => [list.id, list]))
  const selected = byId.get(listId)
  const term = query.trim().toLowerCase()
  const archived = cards.filter((card) => card.archivedAt != null)
  const results = archived
    .filter(
      (card) =>
        (!selected || card.listId === selected.id) &&
        [card.title, card.description, byId.get(card.listId)?.title].some((text) =>
          text?.toLowerCase().includes(term),
        ),
    )
    .toSorted((a, b) => (b.archivedAt ?? 0) - (a.archivedAt ?? 0))

  function reset() {
    setQuery('')
    setListId('')
  }

  function restoreAll() {
    if (!confirmation) return
    void run(async () => {
      setRestored('')
      try {
        const { change } = await submit({
          type: 'cards.restore-all',
          revision: confirmation.revision,
        })
        if (change.kind === 'cards.restored') {
          reset()
          if (cardId) void clearSelection()
          setRestored(
            `Restored ${change.ids.length} ${change.ids.length === 1 ? 'card' : 'cards'} to the board.`,
          )
        }
      } finally {
        setConfirmation(undefined)
      }
    })
  }

  const picked = results.find((card) => card.id === cardId)
  async function restore(card: Card) {
    setRestored('')
    await submit({ type: 'card.restore', id: card.id, version: card.version })
    if (cardId) void clearSelection()
    setRestored(`Restored “${card.title}” to ${byId.get(card.listId)?.title ?? 'the board'}.`)
  }
  const groups = new Map<string, typeof results>()
  for (const card of results) {
    const day = archiveDate.format(card.archivedAt)
    const group = groups.get(day)
    if (group) group.push(card)
    else groups.set(day, [card])
  }
  return (
    <main className="mx-auto flex h-[calc(100dvh-4rem)] min-h-96 max-w-[1260px] flex-col px-3 pt-2 pb-4 font-account sm:px-7 md:h-[calc(100dvh-4.75rem)] md:pt-5 md:pb-8">
      <div className="mb-4 flex items-end justify-between gap-2 sm:mb-6">
        <div className="min-w-0">
          <Link
            to="/b/$boardId"
            params={{ boardId: board.id }}
            aria-label={`Back to ${board.title}`}
            className="inline-flex max-w-full items-center gap-2 text-sm font-medium text-muted hover:text-ink"
          >
            <ArrowLeft size={15} className="shrink-0" />
            <BoardMark board={board} className="h-5 w-7 rounded" />
            <span className="truncate">{board.title}</span>
          </Link>
          <h1 className="mt-1 flex items-center gap-2 text-xl font-semibold tracking-tight sm:text-3xl">
            Archived cards{' '}
            <span className="rounded-lg bg-ink/5 px-2 text-sm font-medium text-muted tabular-nums">
              {archived.length}
            </span>
          </h1>
        </div>
        {archived.length > 0 && (
          <Button
            variant="secondary"
            controlSize="sm"
            onClick={() => setConfirmation({ count: archived.length, revision: board.revision })}
            disabled={busy}
          >
            <Reply size={15} /> Restore all
          </Button>
        )}
      </div>
      {error}
      {cardId && !picked && archived.length > 0 && (
        <p className="mb-3 text-sm text-muted">
          This card is no longer in the archive.{' '}
          <Button variant="text" onClick={clearSelection}>
            Show all cards
          </Button>
        </p>
      )}
      <p role="status" className="mb-3 text-sm font-medium text-success wrap-anywhere empty:hidden">
        {restored}
      </p>
      {archived.length > 0 ? (
        <div className="flex min-h-0 flex-1 flex-col">
          <div className="mb-3 flex flex-wrap items-center gap-2">
            <SearchInput
              className="block flex-1 basis-44 sm:max-w-sm"
              aria-label="Search archived cards"
              placeholder="Search archived cards"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value)
                if (cardId) void clearSelection()
              }}
            />

            <Dropdown
              label="Filter by list"
              appearance="pill"
              className="w-32 sm:w-44"
              value={selected?.id ?? ''}
              onChange={(id) => {
                setListId(id)
                if (cardId) void clearSelection()
              }}
              options={[
                { value: '', label: 'All lists' },
                ...lists.map((list) => ({
                  value: list.id,
                  label: list.title,
                  icon: <ListMark icon={list.icon} color={list.color} />,
                })),
              ]}
            />
            <span className="ml-auto text-xs text-muted">
              {term || selected ? `${results.length} of ${archived.length} shown` : 'Newest first'}
            </span>
          </div>
          <div className="min-h-0 overflow-y-auto px-1 pb-4">
            {Array.from(groups, ([day, group]) => (
              <section key={day}>
                <h2 className="pt-4 pb-3 text-sm font-semibold text-muted">{day}</h2>
                <div className="grid items-start gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
                  {group.map((card) => {
                    const list = byId.get(card.listId)
                    return (
                      <article
                        key={card.id}
                        className="min-w-0 overflow-hidden rounded-2xl border border-ink/10 bg-white shadow-card transition-shadow hover:shadow-float"
                      >
                        <Link
                          className="block rounded-xl focus-visible:-outline-offset-2"
                          to="/b/$boardId/archive"
                          params={{ boardId: board.id }}
                          search={{ card: card.id }}
                          resetScroll={false}
                          aria-label={card.title}
                        >
                          <CardFace card={card} />
                        </Link>
                        <footer className="mx-3 flex items-center justify-between gap-2 border-t border-line/70 py-2 text-xs font-medium text-muted">
                          <span className="flex min-w-0 items-center gap-1.5">
                            {list && (
                              <>
                                <ListMark icon={list.icon} color={list.color} />
                                <span className="truncate">{list.title}</span>
                              </>
                            )}
                          </span>
                          <Button
                            variant="text"
                            aria-label={`Restore ${card.title}`}
                            disabled={busy}
                            onClick={() => run(() => restore(card))}
                          >
                            <Reply size={14} />
                            Restore
                          </Button>
                        </footer>
                      </article>
                    )
                  })}
                </div>
              </section>
            ))}
            {!results.length && (
              <div className="py-10 text-center">
                <p className="mb-2 text-sm font-medium">No matching cards.</p>
                <Button variant="text" onClick={reset}>
                  Clear search and filters
                </Button>
              </div>
            )}
          </div>

          {picked && (
            <ArchivedCard
              card={picked}
              lists={lists}
              siblings={results}
              roster={roster}
              close={clearSelection}
              browse={(next) =>
                void navigate({ search: { card: next.id }, replace: true, resetScroll: false })
              }
              restore={() => restore(picked)}
            />
          )}
        </div>
      ) : (
        <div className="my-auto flex flex-col items-center gap-3 pb-16 text-center">
          <div className="relative mb-3">
            <BoardMark
              board={board}
              className="h-16 w-24 -rotate-6 rounded-xl border-4 border-white shadow-card"
            />
            <span className="absolute -right-2 -bottom-2 grid size-10 place-items-center rounded-xl bg-white text-muted shadow-card">
              <Archive size={21} />
            </span>
          </div>
          <h2 className="section-title">No archived cards</h2>
          <p className="max-w-xs text-sm leading-6 text-muted">
            Open a card and select Archive, or use the list menu to{' '}
            <strong>Archive completed cards</strong>.
          </p>
        </div>
      )}
      {confirmation && (
        <Modal
          title="Restore all archived cards?"
          icon={Reply}
          onDismiss={() => {
            if (!busy) setConfirmation(undefined)
          }}
        >
          <p className="text-sm leading-6">
            This returns {confirmation.count} {confirmation.count === 1 ? 'card' : 'cards'} to their
            original lists on <strong className="wrap-anywhere">{board.title}</strong>. Each card
            keeps its completion status.
          </p>
          {results.length !== archived.length && (
            <p className="mt-2 text-sm font-semibold">
              This includes cards hidden by your current filters.
            </p>
          )}
          <div className="mt-6 flex justify-end gap-2">
            <Button
              data-focus
              variant="secondary"
              disabled={busy}
              onClick={() => setConfirmation(undefined)}
            >
              Cancel
            </Button>
            <Button disabled={busy} onClick={restoreAll}>
              {busy ? 'Restoring…' : 'Restore all'}
            </Button>
          </div>
        </Modal>
      )}
    </main>
  )
}
