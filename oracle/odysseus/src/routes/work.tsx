import { createFileRoute, Link, useRouter } from '@tanstack/react-router'
import { useEffect, useState } from 'react'
import { ApiError, api } from '../client/api'
import { dueLabel, useToday } from '../client/dates'
import { Calendar, Check, ChevronRight, ListTodo } from '../components/icons'
import { useOperation } from '../components/primitives'
import { SearchInput, Button, buttonStyle } from '../components/ui'
import { listPalette } from '../domain/model'
import { can } from '../domain/permissions'
import { assignedBoards, assignedCards } from '../server/queries'

export const Route = createFileRoute('/work')({
  head: () => ({ meta: [{ title: 'My work · Open Board' }] }),
  // On Back from a card, wait for current versions before enabling completion.
  // Otherwise a stale background read can race the first write and its refresh.
  loader: {
    handler: () => Promise.all([assignedCards(), assignedBoards()]),
    staleReloadMode: 'blocking',
  },
  component: MyWork,
})

type Assignment = Awaited<ReturnType<typeof assignedCards>>[number]

function MyWork() {
  const { viewer } = Route.useRouteContext()
  const canUpdate = can(viewer?.role, 'card.update')
  const [cards, boards] = Route.useLoaderData()
  const refreshing = Route.useMatch({ select: (match) => !!match.isFetching })
  const router = useRouter()
  const today = useToday()
  const [search, setSearch] = useState('')
  const [completed, setCompleted] = useState(false)
  const [notice, setNotice] = useState('')
  const { busy, run, error } = useOperation()
  const query = search.trim().toLowerCase()
  const assigned = boards.filter((board) => board.title.toLowerCase().includes(query))
  const open = cards.filter((card) => !card.completed).length
  const groups = new Map<string, Assignment[]>()
  for (const card of cards) {
    if (card.completed !== completed) continue
    if (
      query &&
      ![card.title, card.board, card.list].some((text) => text.toLowerCase().includes(query))
    )
      continue
    const label = completed
      ? 'Completed cards'
      : !card.dueDate
        ? 'No due date'
        : card.dueDate < today
          ? 'Overdue'
          : card.dueDate === today
            ? 'Today'
            : 'Upcoming'
    const group = groups.get(label) ?? []
    group.push(card)
    groups.set(label, group)
  }

  // Refreshing on return avoids one live connection per board.
  useEffect(() => {
    function refresh() {
      void router.invalidate()
    }
    const interval = window.setInterval(() => {
      if (!document.hidden) refresh()
    }, 30000)
    window.addEventListener('focus', refresh)
    window.addEventListener('online', refresh)
    return () => {
      window.clearInterval(interval)
      window.removeEventListener('focus', refresh)
      window.removeEventListener('online', refresh)
    }
  }, [router])

  function toggle(card: Assignment) {
    if (!canUpdate) return
    setNotice('')
    void run(async () => {
      try {
        await api.change(card.boardId, {
          type: 'card.update',
          id: card.id,
          version: card.version,
          fields: { completed: !card.completed },
        })
      } catch (cause) {
        if (cause instanceof ApiError && [401, 403, 404, 409].includes(cause.status)) {
          await router.invalidate()
          throw new Error(
            'The card or your access changed. Check the updated list before trying again.',
            { cause },
          )
        }
        throw cause
      }
      await router.invalidate({ sync: true })
      setNotice(`${card.title} marked ${card.completed ? 'incomplete' : 'complete'}.`)
    })
  }

  return (
    <div className="font-account">
      <main className="mx-auto max-w-[880px] px-4 pt-5 pb-16 sm:px-7 md:pt-10">
        <h1 className="page-title">My work</h1>
        <p className="mt-1 text-sm text-muted">
          Boards and cards assigned to you in this organization.
        </p>
        <div className="mt-6 mb-5 flex flex-wrap items-center justify-between gap-3">
          <div
            role="group"
            aria-label="Work status"
            className="relative isolate grid max-w-full grid-cols-2 rounded-full bg-white/80 p-1 shadow-card"
          >
            <span
              aria-hidden="true"
              className={`pointer-events-none absolute inset-y-1 left-1 -z-10 w-[calc(50%-0.25rem)] rounded-full bg-charcoal shadow-card motion-safe:transition-transform motion-safe:duration-200 motion-safe:ease-out ${completed ? 'translate-x-full' : ''}`}
            />
            {['Open', 'Completed'].map((label, index) => (
              <button
                key={label}
                type="button"
                aria-pressed={completed === !!index}
                className="flex min-h-9 items-center justify-center gap-2 rounded-full px-3.5 text-[13px] font-semibold text-muted transition-colors aria-pressed:text-white aria-[pressed=false]:hover:text-ink motion-safe:duration-150 pointer-coarse:min-h-10"
                onClick={() => setCompleted(!!index)}
              >
                {label}{' '}
                <span className="tabular-nums">
                  {index ? cards.length - open : open + boards.length}
                </span>
              </button>
            ))}
          </div>
          <SearchInput
            className="w-full sm:w-64"
            aria-label="Search my work"
            placeholder="Find a card, board or list"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
        </div>
        <p role="status" className="sr-only">
          {notice}
        </p>
        {error}
        {!completed && assigned.length > 0 && (
          <section aria-label="Assigned boards" className="mb-6">
            <h2 className="mb-2 text-sm font-semibold">Assigned boards</h2>
            <div className="grid gap-2 sm:grid-cols-2">
              {assigned.map((board) => (
                <Link
                  key={board.id}
                  to="/b/$boardId"
                  params={{ boardId: board.id }}
                  className="flex items-center gap-3 rounded-2xl bg-white p-4 compact:p-2.5 text-sm font-semibold shadow-card hover:text-accent"
                >
                  <ListTodo />
                  <span className="truncate">{board.title}</span>
                  <ChevronRight className="ml-auto" />
                </Link>
              ))}
            </div>
          </section>
        )}
        <div className="space-y-6">
          {Array.from(groups, ([label, items]) => (
            <section key={label} aria-label={label}>
              <h2 className="mb-2 flex items-center gap-2 text-[14px] font-semibold">
                {label}{' '}
                <span className="text-xs font-medium tabular-nums text-muted">{items.length}</span>
              </h2>
              <ul className="divide-y divide-line/75 rounded-[20px] border border-ink/10 bg-white p-1.5 shadow-card">
                {items.map((card) => (
                  <li
                    key={card.id}
                    className="flex min-w-0 items-center gap-1 rounded-[14px] px-1 hover:bg-soft sm:px-2"
                  >
                    <button
                      type="button"
                      className="group grid size-9 shrink-0 place-items-center rounded-full text-muted hover:bg-success/10"
                      aria-label={`Mark ${card.title} ${completed ? 'incomplete' : 'complete'}`}
                      disabled={!canUpdate || busy || refreshing}
                      onClick={() => toggle(card)}
                    >
                      <Check
                        size={18}
                        className={
                          completed
                            ? 'rounded-full bg-success p-0.5 text-white'
                            : 'rounded-full border-[1.5px] border-stone-400 p-0.5 text-transparent group-hover:border-success group-hover:text-success'
                        }
                      />
                    </button>
                    <Link
                      to="/b/$boardId"
                      params={{ boardId: card.boardId }}
                      search={{ card: card.id }}
                      className="grid min-w-0 flex-1 grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 rounded-xl py-3 pr-1 compact:gap-y-0 compact:py-1.5 sm:grid-cols-[minmax(0,1fr)_auto_auto]"
                    >
                      <span
                        className={`font-[600] leading-snug wrap-anywhere ${completed ? 'text-muted line-through' : ''}`}
                      >
                        {card.title}
                      </span>
                      <span className="col-start-1 row-start-2 flex min-w-0 items-center gap-1.5 text-[13px] text-muted">
                        <span className="truncate">{card.board}</span>
                        <ChevronRight size={13} className="shrink-0" />
                        <span
                          className="size-2 shrink-0 rounded-full"
                          style={{ backgroundColor: listPalette[card.color] }}
                        />
                        <span className="truncate">{card.list}</span>
                      </span>
                      {card.dueDate && (
                        <time
                          dateTime={card.dueDate}
                          title={card.dueDate}
                          className={`col-start-1 row-start-3 flex items-center gap-1.5 text-xs font-semibold sm:col-start-2 sm:row-span-2 sm:row-start-1 ${label === 'Overdue' ? 'text-danger' : 'text-muted'}`}
                        >
                          <Calendar size={14} /> {dueLabel(card.dueDate, today)}
                        </time>
                      )}
                      <ChevronRight
                        size={16}
                        className="col-start-2 row-span-2 row-start-1 text-muted sm:col-start-3"
                      />
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
        {!groups.size && (completed || !assigned.length) && (
          <div className="flex flex-col items-center gap-3 rounded-[22px] border border-ink/10 bg-white/80 px-4 py-12 text-center shadow-card">
            <ListTodo size={24} className="text-muted" />
            <p className="font-semibold">
              {query
                ? 'No matching cards'
                : completed
                  ? 'No completed cards yet'
                  : 'No open assignments'}
            </p>
            {query ? (
              <Button variant="text" onClick={() => setSearch('')}>
                Clear search
              </Button>
            ) : (
              <>
                <p className="max-w-xs text-sm text-muted">
                  {completed
                    ? 'Completed assignments will appear here.'
                    : 'Open a card and choose your name under Assignee to add it here.'}
                </p>
                <Link to="/" className={buttonStyle('secondary', 'mt-1 rounded-full')}>
                  Browse boards
                </Link>
              </>
            )}
          </div>
        )}
      </main>
    </div>
  )
}
