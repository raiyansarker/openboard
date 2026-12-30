import { Dropdown } from './dropdown'
import { Link, useRouter } from '@tanstack/react-router'
import { useEffect, useRef, useState } from 'react'
import { api } from '../client/api'
import { apiOrigin, apiUrl } from '../client/http'
import { dueLabel, useToday } from '../client/dates'
import type { Command } from '../domain/commands'
import type { GuestRole } from '../domain/guests'
import { type publicBoard, publicComments } from '../server/public-board'
import { boardSurface, listStyle } from './board-design'
import { LinkedText } from './compact-links'
import { CardFace } from './card-face'
import { Check, Edit, Eye, Globe, Lock, Plus, Search, Close } from './icons'
import { ListMark, Modal, Tag, useOperation } from './primitives'
import { RichContent } from './rich-editor'
import { Checkbox, Input, Button, PanelForm } from './ui'

type Snapshot = NonNullable<Awaited<ReturnType<typeof publicBoard>>>
type PublicCard = Snapshot['items'][number]
type Comments = Awaited<ReturnType<typeof publicComments>>

// CSS backgrounds cannot opt into credentialed CORS. When the API runs on
// another origin, use one local object URL for the background and thumbnail.
function useSharedCover(url: string | undefined, fallback: string) {
  const [cover, setCover] = useState<{ url: string; src: string }>()
  useEffect(() => {
    if (!apiOrigin || !url) return
    const controller = new AbortController()
    let src: string | undefined
    void fetch(url, { credentials: 'include', signal: controller.signal })
      .then((response) => (response.ok ? response.blob() : null))
      .then((blob) => {
        if (!blob || controller.signal.aborted) return
        src = URL.createObjectURL(blob)
        setCover({ url, src })
      })
      .catch(() => {}) // Keep the built-in cover when offline or revoked.
    return () => {
      controller.abort()
      if (src) URL.revokeObjectURL(src)
    }
  }, [url])
  if (!url || !apiOrigin) return url ?? fallback
  return cover?.url === url ? cover.src : fallback
}

export function SharedBoard({
  link,
  snapshot,
  role,
}: {
  link: string
  snapshot: Snapshot
  role?: GuestRole
}) {
  const { board, columns, items } = snapshot
  const editor = role === 'editor'
  const [query, setQuery] = useState<string>()
  const search = useRef<HTMLInputElement>(null)
  const searching = query !== undefined
  useEffect(() => {
    if (searching) search.current?.focus()
  }, [searching])
  const [editing, setEditing] = useState<EditForm>()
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
  const photo = (file: string) => apiUrl(`/api/${role ? 'shared' : 'public'}/${link}/media/${file}`)
  const picture = useSharedCover(
    board.coverVersion ? photo('cover') + '?v=' + board.coverVersion : undefined,
    `/covers/${board.cover ?? 'tide'}.svg`,
  )
  const groups = new Map<string, PublicCard[]>(columns.map((list) => [list.id, []]))
  const filter = query?.trim().toLowerCase()
  const visible = filter
    ? items.filter((card) =>
        [card.title, card.description, ...card.labels.map((label) => label.name)].some((text) =>
          text.toLowerCase().includes(filter),
        ),
      )
    : items
  for (const card of visible) groups.get(card.listId)?.push(card)
  const current = items.find((card) => card.id === selected)
  const completed = items.filter((card) => card.completed).length
  return (
    <main
      className="flex h-dvh flex-col font-account text-ink"
      style={boardSurface(board.pattern, board.tone, picture)}
    >
      <header className="flex shrink-0 flex-wrap items-center gap-3 px-4 py-4 sm:gap-4 sm:px-7 sm:py-6">
        <Link
          to="/"
          aria-label="OpenBoard home"
          className="grid size-10 shrink-0 place-items-center rounded-xl bg-white shadow-card hover:shadow-float"
        >
          <img src="/logo.svg" width="28" height="28" alt="" />
        </Link>
        <span className="hidden h-8 border-l border-ink/15 sm:block" />
        <img
          src={picture}
          className="hidden h-12 w-16 shrink-0 rounded-xl object-cover shadow-card ring-1 ring-ink/10 sm:block"
          alt=""
        />
        <div className="min-w-0 flex-1">
          <p className="flex items-center gap-1 text-xs font-medium text-charcoal">
            {role ? <Lock size={13} /> : <Globe size={13} />}{' '}
            {role ? 'Shared with you' : 'Public board'}
          </p>
          <h1
            className="truncate text-lg font-semibold tracking-tight sm:text-2xl"
            title={board.title}
          >
            {board.title}
          </h1>
        </div>
        {items.length > 0 && (
          <div className="hidden w-32 flex-col gap-1.5 text-xs font-medium tabular-nums lg:flex">
            <span>
              {completed} of {items.length} complete
            </span>
            <div className="h-1.5 overflow-hidden rounded-full bg-white/90 ring-1 ring-ink/5">
              <div
                style={{ width: (completed / items.length) * 100 + '%' }}
                className="h-full rounded-full bg-accent motion-safe:transition-[width]"
              />
            </div>
          </div>
        )}
        <div className="flex items-center gap-1.5">
          {items.length > 0 && (
            <Button
              variant="secondary"
              className="size-9 min-h-0 rounded-full border-0 bg-white/90 p-0 shadow-card"
              aria-label={query === undefined ? 'Find cards' : 'Close search'}
              aria-expanded={query !== undefined}
              onClick={() => setQuery(query === undefined ? '' : undefined)}
            >
              {query === undefined ? <Search /> : <Close />}
            </Button>
          )}
          <span className="flex h-9 shrink-0 items-center gap-1.5 rounded-full bg-white/90 px-3 text-xs font-semibold shadow-card">
            {editor ? <Edit size={15} /> : <Eye size={15} />} {editor ? 'Editor' : 'View only'}
          </span>
        </div>
        {query !== undefined && (
          <div className="flex w-full items-center justify-end gap-3">
            <span className="shrink-0 text-xs tabular-nums" role="status">
              {visible.length} of {items.length} cards
            </span>
            <Input
              type="search"
              placeholder="Find a title, description or label"
              aria-label="Find cards"
              className="min-w-0 max-w-80 rounded-full border-ink/10 shadow-card"
              ref={search}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Escape') setQuery(undefined)
              }}
            />
          </div>
        )}
      </header>
      <div className="flex min-h-0 flex-1 snap-x gap-4 overflow-x-auto scroll-px-4 px-4 pb-4 sm:scroll-px-7 sm:px-7">
        {columns.length === 0 && !editor && (
          <div className="m-auto grid justify-items-center gap-2 rounded-2xl bg-white/90 p-6 shadow-card">
            <img src={picture} className="h-20 w-44 rounded-xl object-cover" alt="" />
            <p className="text-base font-semibold">No lists yet</p>
            <p className="text-muted">New lists will appear here.</p>
          </div>
        )}
        {columns.map((list, index) => {
          const cards = groups.get(list.id) ?? []
          return (
            <section
              key={list.id}
              aria-label={list.title}
              style={listStyle(list)}
              className="flex w-[82vw] min-w-0 flex-none snap-start flex-col sm:w-auto sm:max-w-[22rem] sm:flex-[1_0_17rem]"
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
                {editor && (
                  <Button
                    variant="icon"
                    aria-label={`Rename ${list.title}`}
                    onClick={() => setEditing({ type: 'list.update', list })}
                  >
                    <Edit size={15} />
                  </Button>
                )}
              </header>
              <div className="-mx-1 space-y-2.5 overflow-y-auto px-1 pt-0.5 pb-4">
                {!cards.length && (
                  <p className="rounded-xl border border-dashed border-ink/20 bg-white/45 p-4 text-center text-[13px] text-charcoal">
                    {filter ? 'No matching cards' : 'No cards yet'}
                  </p>
                )}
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
                {editor && (
                  <Button
                    variant="secondary"
                    className="w-full rounded-xl border-ink/5 bg-white/70"
                    onClick={() => setEditing({ type: 'card.create', list })}
                    aria-label={`Add card to ${list.title}`}
                  >
                    <Plus /> Add card
                  </Button>
                )}
              </div>
            </section>
          )
        })}
        {editor && (
          <Button
            variant="secondary"
            className="h-10 w-32 snap-start rounded-xl border-ink/5 bg-white/75"
            onClick={() => setEditing({ type: 'list.create' })}
          >
            <Plus />
            Add list
          </Button>
        )}
      </div>
      {editor && editing ? (
        <GuestEditor
          form={editing}
          columns={columns}
          link={link}
          close={() => setEditing(undefined)}
        />
      ) : (
        current && (
          <Modal title="Card details" className="max-w-xl" onDismiss={() => select(undefined)}>
            <div className="space-y-4 text-sm wrap-anywhere">
              {(current.photoCover || current.cover) && (
                <img
                  crossOrigin="use-credentials"
                  className="max-h-64 w-full rounded-xl object-contain"
                  alt=""
                  src={
                    current.photoCover ? photo(current.photoCover) : `/covers/${current.cover}.svg`
                  }
                />
              )}
              <h2 className="whitespace-pre-wrap text-xl font-semibold">{current.title}</h2>
              {editor && (
                <div className="flex items-center gap-2">
                  <Button
                    variant="secondary"
                    onClick={() => setEditing({ type: 'card.update', card: current })}
                  >
                    <Edit /> Edit card
                  </Button>
                  {columns.length > 1 && (
                    <Button
                      variant="secondary"
                      onClick={() => setEditing({ type: 'card.move', card: current })}
                    >
                      Move card
                    </Button>
                  )}
                </div>
              )}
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
                <p className="whitespace-pre-wrap">
                  <LinkedText text={current.description} />
                </p>
              )}
              {current.checklist.length > 0 && (
                <ul className="space-y-2">
                  {current.checklist.map((item) => (
                    <li key={item.id} className="flex items-start gap-2">
                      <span className="grid size-4 shrink-0 place-items-center rounded border border-line">
                        {item.done && <Check size={13} />}
                      </span>
                      <span className={item.done ? 'text-muted line-through' : ''}>
                        {item.text}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
              {current.commentCount > 0 && (
                <Discussion
                  key={current.id + ':' + current.commentsRevision}
                  card={current}
                  link={link}
                  guest={!!role}
                  photo={photo}
                />
              )}
            </div>
          </Modal>
        )
      )}
    </main>
  )
}

function Discussion({
  card,
  link,
  guest,
  photo,
}: {
  card: PublicCard
  link: string
  guest: boolean
  photo: (id: string) => string
}) {
  const [rows, setRows] = useState<Comments>([])
  const [before, setBefore] = useState<number>()
  const [loading, setLoading] = useState(true)
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    let active = true
    setLoading(true)
    publicComments({ data: { key: link, cardId: card.id, before, guest } })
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
  }, [link, card.id, before, guest])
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

type Column = Snapshot['columns'][number]
type EditForm =
  | { type: 'list.create' }
  | { type: 'list.update' | 'card.create'; list: Column }
  | { type: 'card.update' | 'card.move'; card: PublicCard }

function GuestEditor({
  form,
  columns,
  link,
  close,
}: {
  form: EditForm
  columns: Column[]
  link: string
  close: () => void
}) {
  const router = useRouter()
  const { busy, run, error } = useOperation()
  const card = form.type === 'card.update' ? form.card : undefined
  const initial = form.type === 'list.update' ? form.list.title : (card?.title ?? '')
  const [title, setTitle] = useState(initial)
  const [done, setDone] = useState(card?.completed ?? false)
  const [due, setDue] = useState(card?.dueDate ?? '')
  const [checklist, setChecklist] = useState(card?.checklist ?? [])
  const destinations = columns.filter(
    (list) => form.type !== 'card.move' || list.id !== form.card.listId,
  )
  const [destination, setDestination] = useState(destinations[0]?.id ?? '')
  const dirty =
    initial !== title ||
    done !== (card?.completed ?? false) ||
    due !== (card?.dueDate ?? '') ||
    (card && card.checklist !== checklist)
  const heading = {
    'list.create': 'Add list',
    'list.update': 'Rename list',
    'card.create': 'Add card',
    'card.update': 'Edit card',
    'card.move': 'Move card',
  }[form.type]
  function command(): Command {
    switch (form.type) {
      case 'list.create':
        return { type: form.type, title, icon: 'none', color: 'violet' }
      case 'list.update':
        return { type: form.type, title, id: form.list.id }
      case 'card.create':
        return { type: form.type, title, listId: form.list.id }
      case 'card.move':
        return { type: form.type, id: form.card.id, listId: destination, beforeId: null }
      case 'card.update':
        return {
          type: form.type,
          id: form.card.id,
          version: form.card.version,
          fields: { title, completed: done, dueDate: due || null, checklist },
        }
    }
  }
  return (
    <Modal title={heading} onDismiss={close} protectDraft>
      <PanelForm
        data-draft={dirty || undefined}
        data-saving={busy || undefined}
        onSubmit={(e) => {
          e.preventDefault()
          void run(async () => {
            await api.respondToBoard(link, { type: 'edit', command: command() })
            close()
            await router.invalidate()
          })
        }}
      >
        {form.type === 'card.move' ? (
          <label>
            Destination list
            <Dropdown
              label="Destination list"
              value={destination}
              onChange={setDestination}
              options={destinations.map((list) => ({ value: list.id, label: list.title }))}
            />
          </label>
        ) : (
          <label>
            {form.type.startsWith('list') ? 'List name' : 'Card title'}
            <Input
              data-focus
              required
              maxLength={form.type.startsWith('list') ? 100 : 240}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
            />
          </label>
        )}
        {card && (
          <>
            <label>
              Due date
              <Input type="date" value={due} onChange={(e) => setDue(e.target.value)} />
            </label>
            <label className="flex-row items-center gap-2">
              <Checkbox checked={done} onChange={(e) => setDone(e.target.checked)} />
              Completed
            </label>
            {!!checklist.length && (
              <fieldset className="space-y-2">
                <legend className="mb-2 font-semibold">Checklist</legend>
                {checklist.map((item) => (
                  <label className="flex-row items-start gap-2 wrap-anywhere" key={item.id}>
                    <Checkbox
                      checked={item.done}
                      onChange={() =>
                        setChecklist((items) =>
                          items.map((other) =>
                            other.id === item.id ? { ...other, done: !other.done } : other,
                          ),
                        )
                      }
                    />
                    {item.text}
                  </label>
                ))}
              </fieldset>
            )}
          </>
        )}
        {error}
        <div className="flex justify-end gap-2">
          <Button variant="secondary" disabled={busy} onClick={close}>
            Cancel
          </Button>
          <Button
            type="submit"
            disabled={busy || (form.type === 'card.move' ? !destination : !title.trim())}
          >
            Save
          </Button>
        </div>
      </PanelForm>
    </Modal>
  )
}
