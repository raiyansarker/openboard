import { Dropdown } from './dropdown'
import { Link, useHydrated, useRouteContext, useRouter } from '@tanstack/react-router'
import { useEffect, useRef, useState } from 'react'
import { newId } from '../client/id'
import { useBoard } from '../client/use-board'
import type { Roster } from '../client/use-board-roster'
import { preparePhoto } from '../client/use-photos'
import {
  boardPatterns,
  boardTones,
  type Card,
  covers,
  type Snapshot,
  workflowLists,
} from '../domain/model'
import { can } from '../domain/permissions'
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
import { DensityPreference } from './display-density'
import { CardFace } from './card-face'
import { Archive, ArrowLeft, Check, Image as ImageIcon } from './icons'
import { ListMark, useOperation } from './primitives'
import { Input, Button, Hint } from './ui'

function sampleCard(
  title: string,
  details: Partial<Pick<Card, 'labels' | 'cover' | 'commentCount' | 'completed'>> = {},
): Card {
  return {
    title,
    id: title,
    boardId: 'demo',
    listId: 'demo',
    position: '',
    version: 1,
    description: '',
    descriptionDoc: null,
    commentCount: 0,
    commentsRevision: 0,
    labels: [],
    cover: null,
    photoCover: null,
    dueDate: null,
    assigneeId: null,
    completed: false,
    checklist: [],
    ...details,
  }
}

const demoLists = [
  {
    ...workflowLists[0],
    cards: [
      sampleCard('Write the launch email', { labels: [{ name: 'Copy', color: 'orange' }] }),
      sampleCard('Choose a cover photo', { cover: 'tide' }),
      sampleCard('Schedule the announcement'),
    ],
  },
  {
    ...workflowLists[1],
    cards: [
      sampleCard('Polish the homepage', {
        cover: 'bloom',
        labels: [{ name: 'Design', color: 'violet' }],
      }),
      sampleCard('Test on mobile', { commentCount: 2 }),
    ],
  },
  {
    ...workflowLists[3],
    cards: [
      sampleCard('Pick a launch date', { completed: true }),
      sampleCard('Approve the logo', {
        completed: true,
        labels: [{ name: 'Brand', color: 'teal' }],
      }),
    ],
  },
]

function BoardPreview({ board, roster }: { board: Snapshot['board']; roster: Roster }) {
  return (
    <figure className="sticky top-0 z-10 min-w-0 bg-white pt-2 pb-3 max-lg:-mx-1 max-lg:px-1 lg:pt-0 lg:top-5 lg:col-start-2 lg:row-start-1 lg:pb-0 [@media(max-height:490px)]:static">
      <div
        data-settings-preview
        className="flex h-[clamp(9rem,27dvh,19rem)] flex-col gap-3 overflow-hidden rounded-xl ring-1 ring-ink/10 lg:h-[27rem] lg:gap-4"
        style={boardSurface(board.pattern, board.tone, pictureUrl(board))}
      >
        <div className="mx-auto mt-3 lg:mt-5 flex max-w-[90%] items-center gap-2 rounded-full bg-charcoal px-4 py-2 text-xs font-semibold text-white shadow-float">
          <span className="font-normal opacity-75">Open Board</span>
          <span className="opacity-40">/</span>
          <span className="truncate">Studio launch</span>
        </div>
        <section
          aria-label="Board preview"
          // oxlint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- keyboard users need to scroll the read-only demo on narrow screens
          tabIndex={0}
          className="grid min-h-0 flex-1 snap-x snap-proximity auto-cols-[80%] grid-flow-col grid-rows-[min-content] gap-3 overflow-auto overscroll-x-contain scroll-px-4 max-lg:overflow-y-hidden px-4 pb-4 [zoom:0.75] [scrollbar-width:thin] [scrollbar-color:#25252333_transparent] sm:auto-cols-[calc(50%-0.5rem)] lg:auto-cols-[calc((100%-1.5rem)/3)]"
        >
          {demoLists.map((list, index) => (
            <div key={list.title} className="min-w-0 snap-start space-y-2" style={listStyle(list)}>
              <h2 className="list-heading flex h-10 items-center gap-2 rounded-[14px] px-3 font-account text-[15px] font-[660] shadow-card tracking-tight">
                <ListMark
                  icon={list.icon}
                  color={list.color}
                  stage={{ index, count: demoLists.length }}
                />
                <span className="truncate">{list.title}</span>
                <span className="min-w-5 rounded-full bg-white/80 px-1.5 text-center font-sans text-xs/5 font-semibold text-muted tabular-nums">
                  {list.cards.length}
                </span>
              </h2>
              {list.cards.map((card) => (
                <div className="card-surface" key={card.id}>
                  <CardFace card={card} roster={roster} />
                </div>
              ))}
            </div>
          ))}
        </section>
      </div>
      <figcaption className="mt-3 hidden items-center justify-between gap-2 text-xs text-muted lg:flex">
        <span className="font-semibold text-ink">Board preview</span>
        <span>Sample cards</span>
      </figcaption>
    </figure>
  )
}

type Appearance = Partial<Pick<Snapshot['board'], 'tone' | 'pattern' | 'cover'>>

export function BoardSettings({ initial }: { initial: Snapshot }) {
  const router = useRouter()
  const { viewer } = useRouteContext({ from: '__root__' })
  const hydrated = useHydrated()
  const { board: saved, submit, end, roster } = useBoard(initial, viewer)
  const queued = useRef<Appearance | undefined>(undefined)
  const [preview, setPreview] = useState<Appearance>()
  const board = { ...saved, ...preview }
  const { busy, run, error } = useOperation()
  const [name, setName] = useState<string>()
  const title = name ?? board.title
  const picture = board.coverVersion ? 'Your photo' : coverLabels[coverOf(board)]
  useEffect(() => {
    document.title = `${board.title} design · Open Board`
  }, [board.title])

  const refreshRoster = roster.refresh
  useEffect(() => {
    void refreshRoster()
  }, [refreshRoster])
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
      await submit({ type: 'board.cover' }, [{ id: newId(), file: await preparePhoto(file) }])
    })

  return (
    <main className="mx-auto max-w-[1160px] px-3 pt-3 pb-16 font-account sm:px-7 md:pt-6">
      <div className="mb-5 flex items-end justify-between gap-3">
        <div className="min-w-0">
          <Link
            to="/b/$boardId"
            params={{ boardId: board.id }}
            aria-label="Back to board"
            className="inline-flex max-w-full items-center gap-2 text-sm font-medium text-muted hover:text-ink"
          >
            <ArrowLeft size={15} className="shrink-0" />
            <img src={pictureUrl(board)} alt="" className="h-5 w-7 shrink-0 rounded object-cover" />
            <span className="truncate">{board.title}</span>
          </Link>
          <h1 className="page-title mt-2">Board settings</h1>
        </div>
        <Link
          to="/b/$boardId/archive"
          params={{ boardId: board.id }}
          className="mb-1 inline-flex min-h-9 shrink-0 items-center gap-2 rounded-lg border border-line bg-white px-3 text-[13px] font-semibold hover:bg-soft"
        >
          <Archive size={15} />
          Archive
        </Link>
      </div>
      <div className="divide-y divide-line rounded-2xl border border-line bg-white shadow-card">
        <section className="grid grid-cols-1 items-start gap-x-8 gap-y-4 p-4 sm:p-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
          <div className="min-w-0">
            <label htmlFor="board-name" className="mb-1.5">
              Board name
            </label>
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
              <Input
                id="board-name"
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
          </div>
          <label className="flex min-w-0 flex-col gap-1.5">
            Board assignee
            <Dropdown
              label="Board assignee"
              value={board.assigneeId ?? ''}
              disabled={!hydrated || busy || !roster.members}
              onChange={(value) => {
                void run(async () => {
                  await submit({ type: 'board.assign', assigneeId: value || null })
                })
              }}
              options={[
                { value: '', label: 'Unassigned' },
                ...(board.assigneeId && !roster.members?.has(board.assigneeId)
                  ? [{ value: board.assigneeId, label: roster.name(board.assigneeId) }]
                  : []),
                ...Array.from(roster.members?.values() ?? [], (person) => ({
                  value: person.id,
                  label: `${person.name} (${person.email})`,
                })),
              ]}
            />
          </label>
          {roster.failed && (
            <Button variant="text" onClick={() => void roster.refresh()}>
              Retry loading members
            </Button>
          )}

          <div className="lg:col-span-2">
            <Hint>Members of this organization can open and edit this board.</Hint>
          </div>
        </section>
        <section className="p-4 sm:p-6">
          <div className="mb-5 flex items-baseline justify-between gap-2">
            <h2 className="section-title">Appearance</h2>
            <p className="text-xs text-muted" role="status">
              {preview ? 'Saving…' : 'Saves automatically'}
            </p>
          </div>
          <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-3 max-lg:pb-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] lg:gap-8">
            <BoardPreview board={board} roster={roster} />
            <fieldset
              disabled={!hydrated || (busy && !preview)}
              aria-busy={busy}
              className="flex min-w-0 flex-col gap-5"
            >
              <legend className="sr-only">Appearance</legend>
              <div className="flex flex-col gap-3">
                <div className="flex justify-between text-[13px]">
                  <h3 className="font-semibold">Background</h3>
                  <span className="text-muted">{picture}</span>
                </div>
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
                  <div className="grid grid-cols-3 gap-2.5">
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
                          className="aspect-[2.45] w-full rounded-xl object-cover"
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
                  <UploadPicture busy={busy} onPick={upload} hydrated={hydrated} />
                  <span className="flex-1 text-xs text-muted">JPEG, PNG or WebP</span>
                </div>
              </div>

              <div className="flex flex-col gap-4">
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
              </div>
            </fieldset>
          </div>
        </section>
        <div className="p-4 sm:p-6">
          <DensityPreference />
        </div>
      </div>
      {error && <div className="mt-3">{error}</div>}
      {can(viewer?.role, 'board.delete') && (
        <section className="mt-6 flex flex-wrap items-center justify-between gap-4 px-1">
          <div>
            <h2 className="font-semibold">Delete board</h2>
            <p className="mt-1 text-[13px] text-muted">
              Permanently delete all lists, cards, archived cards and comments.
            </p>
          </div>
          <DeleteBoard onDelete={remove} disabled={busy} />
        </section>
      )}
    </main>
  )
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-2">
      <p className="text-[13px] font-semibold">{label}</p>
      {children}
    </div>
  )
}

function UploadPicture({
  busy,
  onPick,
  hydrated,
}: {
  hydrated: boolean
  busy: boolean
  onPick: (file: File) => void
}) {
  const input = useRef<HTMLInputElement>(null)
  return (
    <>
      {hydrated && (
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
      )}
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
        className="grid h-9 w-full place-items-center rounded-lg ring-1 ring-ink/10 ring-offset-2 ring-offset-white transition-shadow group-hover:ring-ink/25 group-aria-pressed:ring-2 group-aria-pressed:ring-accent"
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
      <Button variant="secondary" className="text-danger" onClick={() => setConfirming(true)}>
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
