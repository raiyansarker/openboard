import { Link, useRouter } from '@tanstack/react-router'
import { useRef, useState } from 'react'
import { api, errorText } from '../client/api'
import type { Command } from '../domain/commands'
import { type Board, boardPatterns, boardTones, covers, type Snapshot } from '../domain/model'
import {
  boardSurface,
  coverLabels,
  coverOf,
  patternLabels,
  pictureUrl,
  toneLabels,
} from './board-design'
import { ArrowLeft, Check, Image as ImageIcon, Sliders } from './icons'
import { Button, Hint } from './ui'

type State = { board: Board; saving: boolean; error: string }

// Board design lives on the board row, so this page talks to the same command
// endpoint the board page uses and paints the result with the same helper. Every
// control applies at once: a design tool should show, not ask twice.
export function BoardSettings({ initial }: { initial: Snapshot }) {
  const router = useRouter()
  const [state, setState] = useState<State>({ board: initial.board, saving: false, error: '' })
  const { board } = state
  const [title, setTitle] = useState(board.title)
  const counts = {
    lists: initial.lists.length,
    cards: initial.cards.length,
    comments: initial.cards.reduce((total, card) => total + card.commentCount, 0),
  }

  async function send(command: Command) {
    setState((current) => ({ ...current, saving: true, error: '' }))
    try {
      const event = await api.change(board.id, command)
      setState((current) => ({ ...current, board: event.board, saving: false }))
      return true
    } catch (error) {
      setState((current) => ({ ...current, saving: false, error: errorText(error) }))
      return false
    }
  }

  const rename = async () => {
    if (await send({ type: 'board.rename', title })) void router.invalidate()
  }

  const remove = async () => {
    if (await send({ type: 'board.delete' })) await router.navigate({ to: '/' })
  }

  const upload = async (file: File) => {
    setState((current) => ({ ...current, saving: true, error: '' }))
    try {
      const event = await api.change(board.id, { type: 'board.cover' }, [
        { id: crypto.randomUUID(), file },
      ])
      setState((current) => ({ ...current, board: event.board, saving: false }))
    } catch (error) {
      setState((current) => ({ ...current, saving: false, error: errorText(error) }))
    }
  }

  return (
    <main className="min-h-dvh bg-[#f1ece3] px-4 py-6 sm:px-8 sm:py-10">
      <div className="mx-auto flex w-full max-w-5xl flex-col gap-5">
        <header className="flex flex-wrap items-end justify-between gap-3">
          <div className="min-w-0">
            <p className="flex items-center gap-1.5 text-[11px] font-semibold tracking-[0.14em] text-muted uppercase">
              <Sliders size={12} /> Board design
            </p>
            <h1 className="truncate font-display text-2xl font-semibold">{board.title}</h1>
          </div>
          <Link
            to="/b/$boardId"
            params={{ boardId: board.id }}
            className="inline-flex min-h-9.5 shrink-0 items-center gap-1.5 rounded-full bg-charcoal px-4 text-[13px] font-semibold text-white shadow-float transition-colors hover:bg-ink"
          >
            Back to board <ArrowLeft size={14} className="rotate-180" />
          </Link>
        </header>

        {/* The surface itself is the preview: pattern, paper and picture at once. */}
        <div
          data-settings-preview
          className="relative flex h-44 items-end overflow-hidden rounded-[26px] shadow-card ring-1 ring-ink/10 sm:h-56"
          style={boardSurface(board.pattern, board.tone, pictureUrl(board), 0.25)}
        >
          <div className="absolute inset-0 bg-gradient-to-t from-ink/70 via-ink/20 to-transparent" />
          <div className="relative flex w-full items-end justify-between gap-3 p-5">
            <div className="min-w-0 text-white">
              <p className="text-[10px] font-semibold tracking-[0.16em] uppercase opacity-80">
                Live preview · {coverLabels[coverOf(board)]}
              </p>
              <p className="truncate font-display text-xl font-semibold drop-shadow-sm">
                {board.title}
              </p>
            </div>
            <div className="flex shrink-0 flex-wrap justify-end gap-1.5 text-[11px] font-semibold text-ink">
              <span className="rounded-full bg-white/90 px-2.5 py-1 shadow-xs backdrop-blur">
                {toneLabels[board.tone]}
              </span>
              <span className="rounded-full bg-white/90 px-2.5 py-1 shadow-xs backdrop-blur">
                {patternLabels[board.pattern]}
              </span>
            </div>
          </div>
        </div>

        <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_16rem] lg:items-start">
          <div className="flex flex-col gap-4">
            <Panel title="Paper and pattern" note="Applies to the board surface">
              <Row label="Paper">
                <div className="grid grid-cols-3 gap-2 sm:grid-cols-6">
                  {boardTones.map((tone) => (
                    <Swatch
                      key={tone}
                      label={toneLabels[tone]}
                      selected={board.tone === tone}
                      style={boardSurface(board.pattern, tone)}
                      onSelect={() => void send({ type: 'board.design', tone })}
                    />
                  ))}
                </div>
              </Row>
              <Row label="Pattern">
                <div className="grid grid-cols-3 gap-2 sm:grid-cols-5">
                  {boardPatterns.map((pattern) => (
                    <Swatch
                      key={pattern}
                      label={patternLabels[pattern]}
                      selected={board.pattern === pattern}
                      style={boardSurface(pattern, board.tone)}
                      onSelect={() => void send({ type: 'board.design', pattern })}
                    />
                  ))}
                </div>
              </Row>
              {state.error ? <p className="text-[13px] text-danger">{state.error}</p> : null}
            </Panel>

            <Panel
              title="Picture"
              note={board.coverVersion ? 'Your photo' : coverLabels[coverOf(board)]}
            >
              <div className="flex flex-wrap items-center gap-2">
                <UploadPicture busy={state.saving} onPick={upload} />
                {board.coverVersion ? (
                  <Button
                    variant="secondary"
                    disabled={state.saving}
                    onClick={() => void send({ type: 'board.cover.remove' })}
                  >
                    Use a preset
                  </Button>
                ) : null}
                <span className="text-[11px] text-muted">JPEG, PNG or WebP up to 512 KB.</span>
              </div>
              <div className="grid grid-cols-3 gap-2.5 sm:grid-cols-6">
                {covers.map((cover) => (
                  <button
                    key={cover}
                    type="button"
                    aria-label={coverLabels[cover]}
                    aria-pressed={coverOf(board) === cover}
                    title={coverLabels[cover]}
                    onClick={() => void send({ type: 'board.design', cover })}
                    className="group relative overflow-hidden rounded-xl ring-1 ring-ink/10 ring-offset-2 ring-offset-white transition-shadow hover:ring-ink/25 aria-pressed:ring-2 aria-pressed:ring-accent"
                  >
                    <img
                      src={`/covers/${cover}.svg`}
                      alt=""
                      className="aspect-[4/3] w-full object-cover"
                    />
                    {coverOf(board) === cover ? (
                      <span className="absolute inset-0 grid place-items-center bg-ink/25">
                        <span className="grid size-5 place-items-center rounded-full bg-white text-ink">
                          <Check size={12} strokeWidth={2.5} />
                        </span>
                      </span>
                    ) : null}
                  </button>
                ))}
              </div>
              <p className="text-[11px] text-muted">
                The picture tints the board and becomes its thumbnail in the switcher.
              </p>
            </Panel>

            <Panel title="Name and access" note={counts.lists ? 'Public board' : undefined}>
              <form
                className="flex flex-col gap-2 sm:flex-row sm:items-center"
                onSubmit={(event) => {
                  event.preventDefault()
                  void rename()
                }}
              >
                <input
                  aria-label="Board name"
                  value={title}
                  required
                  maxLength={100}
                  onChange={(event) => setTitle(event.target.value)}
                  className="min-w-0 flex-1"
                />
                <Button type="submit" disabled={state.saving || title === board.title}>
                  <Check size={15} />
                  Save name
                </Button>
              </form>
              <Hint>Anyone with the link can open and edit this board.</Hint>
            </Panel>

            <section className="flex flex-col gap-3 rounded-2xl border border-danger/20 bg-danger/[0.04] px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <h2 className="text-[13px] font-semibold text-danger">Delete board</h2>
                <p className="text-[13px] text-muted">
                  Every list, card and comment goes with it. This cannot be undone.
                </p>
              </div>
              <DeleteBoard onDelete={remove} disabled={state.saving} />
            </section>
          </div>

          <aside className="flex flex-col gap-3 rounded-2xl bg-white/80 p-4 shadow-xs ring-1 ring-ink/10 backdrop-blur lg:sticky lg:top-6">
            <p className="text-[10px] font-semibold tracking-[0.14em] text-muted uppercase">
              On this board
            </p>
            <img
              src={pictureUrl(board)}
              alt=""
              className="aspect-[16/9] w-full rounded-xl object-cover ring-1 ring-ink/10"
            />
            <dl className="grid grid-cols-3 gap-2 text-center">
              {[
                ['Lists', counts.lists],
                ['Cards', counts.cards],
                ['Comments', counts.comments],
              ].map(([label, value]) => (
                <div key={String(label)} className="rounded-xl bg-soft/80 py-2">
                  <dt className="text-[10px] font-semibold tracking-wide text-muted uppercase">
                    {label}
                  </dt>
                  <dd className="font-display text-lg font-semibold tabular-nums">{value}</dd>
                </div>
              ))}
            </dl>
            <p className="text-[11px] leading-relaxed text-muted">
              Changes save as you pick them and reach everyone with the board open.
            </p>
          </aside>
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
    <section className="rounded-2xl bg-white/85 p-5 shadow-xs ring-1 ring-ink/10 backdrop-blur">
      <div className="mb-4 flex items-baseline justify-between gap-3 border-b border-line/70 pb-3">
        <h2 className="font-display text-[15px] font-semibold">{title}</h2>
        {note ? <p className="text-[11px] text-muted">{note}</p> : null}
      </div>
      <div className="flex flex-col gap-4">{children}</div>
    </section>
  )
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-2">
      <p className="text-[11px] font-semibold tracking-wide text-muted uppercase">{label}</p>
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
        className="grid aspect-[4/3] w-full place-items-center rounded-xl ring-1 ring-ink/10 ring-offset-2 ring-offset-white transition-shadow group-hover:ring-ink/25 aria-pressed:ring-2 aria-pressed:ring-accent"
        style={style}
      >
        {selected ? (
          <span className="grid size-5 place-items-center rounded-full bg-charcoal text-white">
            <Check size={12} strokeWidth={2.5} />
          </span>
        ) : null}
      </span>
      <span className="text-[11px] text-muted group-aria-pressed:text-ink">{label}</span>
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
