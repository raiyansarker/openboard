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
import { Check, Close, Image as ImageIcon, Sliders } from './icons'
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
    <main className="min-h-dvh px-4 py-6 sm:px-8 sm:py-10">
      <div className="mx-auto flex w-full max-w-3xl flex-col gap-5">
        <header className="flex items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-3">
            <img
              src={pictureUrl(board)}
              alt=""
              className="h-10 w-14 shrink-0 rounded-xl object-cover ring-1 ring-ink/10"
            />
            <div className="min-w-0">
              <p className="flex items-center gap-1.5 text-[11px] font-semibold tracking-wide text-muted uppercase">
                <Sliders size={12} /> Board design
              </p>
              <h1 className="truncate font-display text-xl font-semibold">{board.title}</h1>
            </div>
          </div>
          <Link
            to="/b/$boardId"
            params={{ boardId: board.id }}
            className="inline-flex min-h-9.5 shrink-0 items-center gap-1.5 rounded-full border border-line bg-white px-3.5 text-[13px] font-semibold shadow-xs hover:bg-soft"
          >
            <Close size={15} />
            Back to board
          </Link>
        </header>

        {/* The surface itself is the preview: pattern, paper and picture at once. */}
        <div
          data-settings-preview
          className="flex h-28 items-end rounded-2xl p-4 ring-1 ring-ink/10"
          style={boardSurface(board.pattern, board.tone, pictureUrl(board), 0.6)}
        >
          <span className="rounded-full bg-white/85 px-2.5 py-1 text-[11px] font-semibold text-ink shadow-xs backdrop-blur">
            {toneLabels[board.tone]} · {patternLabels[board.pattern]}
          </span>
        </div>

        <section className="rounded-2xl bg-white p-5 shadow-xs ring-1 ring-ink/10">
          <div className="mb-3 flex items-baseline justify-between">
            <h2 className="text-[13px] font-semibold">Picture</h2>
            <p className="text-[11px] text-muted">
              {board.coverVersion ? 'Your photo' : coverLabels[coverOf(board)]}
            </p>
          </div>
          <div className="mb-3 flex flex-wrap items-center gap-2">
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
          <div className="grid grid-cols-3 gap-2 sm:grid-cols-6">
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
          <p className="mt-3 text-[11px] text-muted">
            The picture tints the board and becomes its thumbnail.
          </p>
        </section>

        <section className="rounded-2xl bg-white p-5 shadow-xs ring-1 ring-ink/10">
          <div className="mb-3 flex items-baseline justify-between">
            <h2 className="text-[13px] font-semibold">Paper</h2>
            <p className="text-[11px] text-muted">{toneLabels[board.tone]}</p>
          </div>
          <div className="grid grid-cols-6 gap-2">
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

          <div className="mt-5 mb-3 flex items-baseline justify-between border-t border-line pt-5">
            <h2 className="text-[13px] font-semibold">Pattern</h2>
            <p className="text-[11px] text-muted">{patternLabels[board.pattern]}</p>
          </div>
          <div className="grid grid-cols-5 gap-2">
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
          {state.error ? <p className="mt-3 text-[13px] text-danger">{state.error}</p> : null}
        </section>

        <section className="rounded-2xl bg-white p-5 shadow-xs ring-1 ring-ink/10">
          <h2 className="mb-3 text-[13px] font-semibold">Name</h2>
          <form
            className="flex flex-col gap-3 sm:flex-row sm:items-center"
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
          <Hint>This is a public board. Anyone with the link can open and edit it.</Hint>
        </section>

        <section className="flex flex-col gap-3 rounded-2xl bg-white/85 p-5 shadow-card ring-1 ring-ink/5 backdrop-blur sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-[13px] font-semibold">Delete board</h2>
            <p className="text-[13px] text-muted">Every list, card and comment goes with it.</p>
          </div>
          <DeleteBoard onDelete={remove} disabled={state.saving} />
        </section>
      </div>
    </main>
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
