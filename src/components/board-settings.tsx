import { Link, useRouter } from '@tanstack/react-router'
import { useEffect, useRef, useState } from 'react'
import { useToday } from '../client/dates'
import { useBoard } from '../client/use-board'
import type { Roster } from '../client/use-board-roster'
import { preparePhoto } from '../client/use-photos'
import { boardPatterns, boardTones, covers, type Snapshot } from '../domain/model'
import { groupCards } from '../domain/placement'
import { BoardUnavailable } from './board-access'
import {
  boardSurface,
  coverLabels,
  coverOf,
  listStyle,
  patternLabels,
  pictureUrl,
  toneLabels,
} from './board-design'
import { CardFace } from './card-face'
import { ArrowLeft, Check, Image as ImageIcon, Sliders } from './icons'
import { ListMark, useOperation } from './primitives'
import { Button, Hint } from './ui'

function BoardPreview({ board, lists, cards, roster }: Snapshot & { roster: Roster }) {
  const groups = groupCards(lists, cards)
  const today = useToday()
  const comments = cards.reduce((total, card) => total + card.commentCount, 0)
  return (
    <figure className="sticky top-0 z-10 min-w-0 rounded-[22px] bg-white p-2 shadow-float ring-1 ring-ink/10 lg:top-6 lg:col-start-2 lg:row-start-1 [@media(max-height:490px)]:static">
      <div
        data-settings-preview
        className="flex h-[clamp(10rem,32dvh,22rem)] flex-col gap-3 overflow-hidden rounded-2xl ring-1 ring-ink/5 lg:h-[clamp(22rem,67dvh,39rem)] lg:gap-4"
        style={boardSurface(board.pattern, board.tone, pictureUrl(board))}
      >
        <div className="mx-auto mt-5 flex max-w-[90%] items-center gap-2 rounded-full bg-charcoal px-4 py-2 text-xs font-semibold text-white shadow-float">
          <span className="font-normal opacity-75">OpenBoard</span>
          <span className="opacity-40">/</span>
          <span className="truncate">{board.title}</span>
        </div>
        {lists.length ? (
          <section
            aria-label="Board preview"
            className="grid min-h-0 flex-1 snap-x snap-proximity auto-cols-[80%] grid-flow-col grid-rows-[min-content] gap-4 overflow-auto overscroll-x-contain scroll-px-6 max-lg:overflow-y-hidden px-6 pb-6 [zoom:0.8] [scrollbar-width:thin] [scrollbar-color:#25252333_transparent] sm:auto-cols-[calc(50%-0.5rem)] xl:auto-cols-[calc((100%-2rem)/3)]"
          >
            {lists.map((list, index) => {
              const items = groups.get(list.id) ?? []
              return (
                <div key={list.id} className="min-w-0 snap-start space-y-2" style={listStyle(list)}>
                  <h3 className="list-heading flex h-10 items-center gap-2 rounded-[14px] px-3 font-account text-[15px] font-[660] shadow-card tracking-tight">
                    <ListMark
                      icon={list.icon}
                      color={list.color}
                      stage={{ index, count: lists.length }}
                    />
                    <span className="truncate">{list.title}</span>
                    <span className="min-w-5 rounded-full bg-white/80 px-1.5 text-center font-sans text-xs/5 font-semibold text-muted tabular-nums">
                      {items.length}
                    </span>
                  </h3>
                  {items.slice(0, 7).map((card) => (
                    <div className="card-surface" key={card.id}>
                      <CardFace card={card} today={today} roster={roster} />
                    </div>
                  ))}
                </div>
              )
            })}
          </section>
        ) : (
          <p className="m-auto text-center text-sm font-medium">Your lists will appear here.</p>
        )}
      </div>
      <figcaption className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 px-2 pt-3 pb-1 text-xs text-muted">
        <span className="font-semibold text-ink">Board preview</span>
        <span className="tabular-nums">
          {lists.length} {lists.length === 1 ? 'list' : 'lists'} · {cards.length}{' '}
          {cards.length === 1 ? 'card' : 'cards'} · {comments}{' '}
          {comments === 1 ? 'comment' : 'comments'}
        </span>
      </figcaption>
    </figure>
  )
}

type Appearance = Partial<Pick<Snapshot['board'], 'tone' | 'pattern' | 'cover'>>

export function BoardSettings({ initial }: { initial: Snapshot }) {
  const router = useRouter()
  const { board: saved, lists, cards, submit, end, roster } = useBoard(initial)
  const queued = useRef<Appearance | undefined>(undefined)
  const [preview, setPreview] = useState<Appearance>()
  const board = { ...saved, ...preview }
  const { busy, run, error } = useOperation()
  const [name, setName] = useState<string>()
  const title = name ?? board.title
  const picture = board.coverVersion ? 'Your photo' : coverLabels[coverOf(board)]
  useEffect(() => {
    document.title = `${board.title} design · OpenBoard`
  }, [board.title])

  if (end) return <BoardUnavailable reason={end} />

  // Show choices immediately. While a request is in flight, merge newer choices
  // by field and send them in order. A failed save restores the live board.
  function design(patch: Appearance) {
    setPreview((current) => ({ ...current, ...patch }))
    queued.current = { ...queued.current, ...patch }
    if (busy) return
    void run(async () => {
      try {
        while (queued.current) {
          const next = queued.current
          queued.current = undefined
          await submit({ type: 'board.design', ...next })
        }
      } finally {
        queued.current = undefined
        setPreview(undefined)
      }
    })
  }

  const remove = () =>
    run(async () => {
      await submit({ type: 'board.delete' })
      await router.navigate({ to: '/' })
    })

  const upload = (file: File) =>
    run(async () => {
      await submit({ type: 'board.cover' }, [
        { id: crypto.randomUUID(), file: await preparePhoto(file) },
      ])
    })

  return (
    <main className="min-h-dvh px-3 py-4 font-account sm:px-8 sm:py-6">
      <div className="mx-auto flex max-w-[1220px] flex-col gap-5">
        <header className="flex items-center gap-3">
          <img
            src={pictureUrl(board)}
            alt=""
            className="size-12 shrink-0 rounded-2xl object-cover shadow-card ring-1 ring-ink/10"
          />
          <div className="min-w-0 flex-1">
            <p className="flex items-center gap-1.5 text-xs font-medium text-muted">
              <Sliders size={14} /> Board settings
            </p>
            <h1 className="truncate text-xl font-[670] tracking-tight sm:text-2xl">
              {board.title}
            </h1>
          </div>
          <Link
            to="/b/$boardId"
            params={{ boardId: board.id }}
            aria-label="Back to board"
            className="inline-flex min-h-9 shrink-0 items-center justify-center gap-1.5 rounded-full bg-charcoal px-4 text-[13px] font-semibold text-white shadow-float transition-colors hover:bg-ink"
          >
            <ArrowLeft size={15} /> Back <span className="hidden sm:inline">to board</span>
          </Link>
        </header>

        <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-4 lg:gap-6 lg:grid-cols-[24rem_minmax(0,1fr)] xl:grid-cols-[26rem_minmax(0,1fr)]">
          <BoardPreview board={board} lists={lists} cards={cards} roster={roster} />
          <div className="flex min-w-0 flex-col gap-4">
            <fieldset
              disabled={busy && !preview}
              aria-busy={busy}
              className="flex min-w-0 flex-col divide-y divide-line overflow-hidden rounded-[22px] bg-white shadow-float ring-1 ring-ink/10 [&>section]:rounded-none [&>section]:shadow-none [&>section]:ring-0"
            >
              <legend className="sr-only">Appearance</legend>
              <Panel title="Picture" note={picture}>
                {board.coverVersion ? (
                  <div className="relative">
                    <img
                      src={pictureUrl(board)}
                      alt="Uploaded board background"
                      className="aspect-[2.35] w-full rounded-xl object-cover"
                    />
                    <Button
                      variant="secondary"
                      className="absolute right-2 bottom-2"
                      disabled={busy}
                      onClick={() =>
                        void run(async () => {
                          await submit({ type: 'board.cover.remove' })
                        })
                      }
                    >
                      Use a preset
                    </Button>
                  </div>
                ) : (
                  <div className="grid grid-cols-3 gap-3">
                    {covers.map((cover) => (
                      <button
                        key={cover}
                        type="button"
                        aria-label={coverLabels[cover]}
                        aria-pressed={coverOf(board) === cover}
                        title={coverLabels[cover]}
                        onClick={() => design({ cover })}
                        className="relative rounded-xl ring-1 ring-ink/10 ring-offset-2 transition-shadow hover:ring-ink/25 aria-pressed:ring-2 aria-pressed:ring-accent"
                      >
                        <img
                          src={`/covers/${cover}.svg`}
                          alt=""
                          className="aspect-[2.1] w-full rounded-xl object-cover"
                        />
                        {coverOf(board) === cover && (
                          <span className="absolute right-1.5 bottom-1.5 grid size-5 place-items-center rounded-full bg-white text-ink shadow-card">
                            <Check size={12} strokeWidth={2.5} />
                          </span>
                        )}
                      </button>
                    ))}
                  </div>
                )}
                <div className="flex flex-wrap items-center gap-2.5">
                  <UploadPicture busy={busy} onPick={upload} />
                  <span className="flex-1 text-xs text-muted">
                    JPEG, PNG or WebP. Large images are resized.
                  </span>
                </div>
              </Panel>

              <Panel title="Paper and pattern" note={busy ? 'Saving…' : 'Saves automatically'}>
                <Row label="Paper">
                  <div className="grid grid-cols-6 gap-2">
                    {boardTones.map((tone) => (
                      <Swatch
                        key={tone}
                        label={toneLabels[tone]}
                        selected={board.tone === tone}
                        style={boardSurface('none', tone)}
                        onSelect={() => design({ tone })}
                      />
                    ))}
                  </div>
                </Row>
                <Row label="Pattern">
                  <div className="grid grid-cols-5 gap-2">
                    {boardPatterns.map((pattern) => (
                      <Swatch
                        key={pattern}
                        label={patternLabels[pattern]}
                        selected={board.pattern === pattern}
                        style={boardSurface(pattern, board.tone)}
                        onSelect={() => design({ pattern })}
                      />
                    ))}
                  </div>
                </Row>
              </Panel>
            </fieldset>
            {error}
            <Panel title="Name and access">
              <form
                className="flex flex-wrap items-center gap-2"
                onSubmit={(event) => {
                  event.preventDefault()
                  void run(async () => {
                    await submit({ type: 'board.rename', title })
                    setName(undefined)
                  })
                }}
              >
                <input
                  aria-label="Board name"
                  value={title}
                  required
                  maxLength={100}
                  className="min-w-24 flex-1"
                  disabled={busy}
                  onChange={(event) => setName(event.target.value)}
                />
                <Button
                  type="submit"
                  disabled={busy || !title.trim() || title.trim() === board.title}
                >
                  Save name
                </Button>
              </form>
              <Hint>Members of this organization can open and edit this board.</Hint>
            </Panel>

            <section className="flex flex-col items-start gap-3 rounded-[22px] border border-danger/15 bg-white px-5 py-4 shadow-card">
              <h2 className="font-display text-base font-semibold text-danger">Delete board</h2>
              <p className="text-[13px] text-muted">
                Every list, card and comment goes with it. This cannot be undone.
              </p>
              <DeleteBoard onDelete={remove} disabled={busy} />
            </section>
          </div>
        </div>
      </div>
    </main>
  )
}

function Panel({
  title,
  note,
  children,
}: {
  title: string
  note?: string
  children: React.ReactNode
}) {
  return (
    <section className="rounded-[22px] bg-white p-4 shadow-card ring-1 ring-ink/10 sm:p-5">
      <div className="mb-3 flex items-baseline justify-between gap-3">
        <h2 className="text-base font-[650] tracking-tight">{title}</h2>
        {note ? <p className="text-xs text-muted">{note}</p> : null}
      </div>
      <div className="flex flex-col gap-4">{children}</div>
    </section>
  )
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-2">
      <p className="text-[13px] font-semibold text-muted">{label}</p>
      {children}
    </div>
  )
}

function UploadPicture({ busy, onPick }: { busy: boolean; onPick: (file: File) => void }) {
  const input = useRef<HTMLInputElement>(null)
  return (
    <>
      <input
        ref={input}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        className="sr-only"
        aria-label="Upload a board picture"
        onChange={(event) => {
          const file = event.target.files?.[0]
          if (file) onPick(file)
          event.target.value = ''
        }}
      />
      <Button variant="secondary" disabled={busy} onClick={() => input.current?.click()}>
        <ImageIcon size={15} />
        Upload a picture
      </Button>
    </>
  )
}

function Swatch({
  label,
  selected,
  style,
  onSelect,
}: {
  label: string
  selected: boolean
  style: ReturnType<typeof boardSurface>
  onSelect: () => void
}) {
  return (
    <button
      type="button"
      aria-label={label}
      aria-pressed={selected}
      title={label}
      onClick={onSelect}
      className="group flex flex-col items-center gap-1.5"
    >
      <span
        aria-hidden="true"
        className="grid aspect-[1.65] w-full place-items-center rounded-xl ring-1 ring-ink/10 ring-offset-2 ring-offset-white transition-shadow group-hover:ring-ink/25 group-aria-pressed:ring-2 group-aria-pressed:ring-accent"
        style={style}
      >
        {selected ? (
          <span className="grid size-5 place-items-center rounded-full bg-charcoal text-white">
            <Check size={12} strokeWidth={2.5} />
          </span>
        ) : null}
      </span>
      <span className="text-xs text-muted group-aria-pressed:font-semibold group-aria-pressed:text-ink">
        {label}
      </span>
    </button>
  )
}

function DeleteBoard({ onDelete, disabled }: { onDelete: () => void; disabled: boolean }) {
  const [confirming, setConfirming] = useState(false)
  if (!confirming)
    return (
      <Button variant="destructive" onClick={() => setConfirming(true)}>
        Delete board
      </Button>
    )
  return (
    <span className="flex items-center gap-2">
      <Button variant="text" onClick={() => setConfirming(false)}>
        Keep it
      </Button>
      <Button variant="destructive" onClick={onDelete} disabled={disabled}>
        Delete for good
      </Button>
    </span>
  )
}
