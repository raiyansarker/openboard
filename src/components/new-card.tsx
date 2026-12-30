import { formatForDisplay } from '@tanstack/react-hotkeys'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectItemIndicator,
  SelectTrigger,
} from '@ui-sdk/react/select'
import { lazy, Suspense, useState } from 'react'
import { preparePhoto, usePhotoPreview } from '../client/use-photos'
import { noFilter, useWorkspace } from '../client/workspace'
import type { BoardList } from '../domain/model'
import { photoTypes } from '../domain/rich-text'
import { CardTitleInput } from './card-composer'
import type { NewCardOptions } from './card-fields'
import { Check, ChevronDown, Close, Enter, Image as ImageIcon, PlusSquare } from './icons'
import { ListMark, Modal, useOperation } from './primitives'
import { Button } from './ui'

// Keep the title ready immediately, even while the shared pickers load.
const Fields = lazy(() =>
  import('./card-fields').then(({ NewCardFields }) => ({ default: NewCardFields })),
)

function Destination({
  lists,
  current,
  change,
}: {
  lists: BoardList[]
  current: BoardList
  change: (id: string) => void
}) {
  function name(list: BoardList, index: number) {
    return (
      <>
        <ListMark color={list.color} icon={list.icon} stage={{ index, count: lists.length }} />
        <span className="truncate">{list.title}</span>
      </>
    )
  }
  return (
    <Select
      value={current.id}
      onValueChange={(value) => {
        if (value) change(value)
      }}
    >
      <SelectTrigger
        aria-label="List"
        className="flex min-w-0 items-center gap-1 rounded-lg bg-soft px-2 py-1.5 text-[13px] font-semibold hover:bg-ink/10 aria-expanded:bg-accent/10"
      >
        {name(current, lists.indexOf(current))}
        <ChevronDown size={14} className="text-muted" />
      </SelectTrigger>
      <SelectContent
        sideOffset={6}
        collisionPadding={8}
        className="z-30 max-h-[min(18rem,var(--available-height))] w-64 max-w-[calc(100vw-1rem)] overflow-y-auto overscroll-contain rounded-2xl border border-line bg-white p-1.5 shadow-panel"
      >
        {lists.map((list, index) => (
          <SelectItem
            key={list.id}
            value={list.id}
            label={list.title}
            className="flex min-h-9 cursor-pointer items-center gap-2 rounded-lg px-2 text-[13px] font-medium data-highlighted:bg-soft"
          >
            {name(list, index)}
            <SelectItemIndicator className="ml-auto text-accent">
              <Check size={16} />
            </SelectItemIndicator>
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
}

export default function NewCard({ listId }: { listId?: string }) {
  const { lists, show, submit, setFilter } = useWorkspace()
  const [destination, setDestination] = useState(listId ?? lists[0]?.id)
  const [title, setTitle] = useState('')
  const [options, setOptions] = useState<NewCardOptions>({
    labels: [],
    dueDate: null,
    cover: null,
    assigneeId: null,
  })
  const [photo, setPhoto] = useState<File | null>(null)
  const preview = usePhotoPreview(photo)
  const { busy, run, error } = useOperation()
  const list = lists.find((entry) => entry.id === destination) ?? lists[0]
  if (!list) return null
  const disabled = busy || !title.trim()

  function create(open: boolean) {
    if (disabled || !list) return
    void run(async () => {
      const file = photo && { id: crypto.randomUUID(), file: await preparePhoto(photo) }
      const { change } = await submit(
        { type: 'card.create', listId: list.id, title, ...options },
        file ? [file] : undefined,
      )
      setFilter(noFilter)
      show(open && change.kind === 'card.put' ? { kind: 'card', id: change.card.id } : null)
    })
  }

  return (
    <Modal
      icon={PlusSquare}
      title="New card"
      protectDraft
      className="max-w-[32rem]"
      onDismiss={() => show(null)}
      headerActions={<Destination lists={lists} current={list} change={setDestination} />}
    >
      <form
        data-draft={
          !!(
            title.trim() ||
            options.labels.length ||
            options.cover ||
            options.dueDate ||
            options.assigneeId ||
            photo
          ) || undefined
        }
        data-saving={busy || undefined}
        className="space-y-4"
        onSubmit={(event) => {
          event.preventDefault()
          create(false)
        }}
      >
        {preview ? (
          <img src={preview} alt="" className="h-28 w-full rounded-xl object-cover" />
        ) : (
          options.cover && (
            <img
              src={`/covers/${options.cover}.svg`}
              alt=""
              className="h-28 w-full rounded-xl object-cover"
            />
          )
        )}
        <CardTitleInput value={title} change={setTitle} busy={busy} submit={create} />
        <Suspense
          fallback={
            <div className="h-8 text-[13px] text-muted" role="status">
              Loading card options…
            </div>
          }
        >
          <Fields
            options={options}
            change={(next) => {
              if (next.cover !== options.cover) setPhoto(null)
              setOptions(next)
            }}
          />
        </Suspense>
        <div className="flex items-center gap-2">
          <label className="relative flex min-h-11 min-w-0 flex-1 cursor-pointer flex-row items-center justify-center gap-2 rounded-xl border border-dashed border-ink/20 bg-soft px-3 py-2 text-[13px] font-medium text-muted transition-colors hover:border-ink/30 hover:text-ink has-focus-visible:ring-2 has-focus-visible:ring-accent">
            <ImageIcon size={15} aria-hidden="true" />
            <span className="truncate">{photo ? photo.name : 'Add a photo cover'}</span>
            <input
              aria-label="Card photo"
              type="file"
              disabled={busy}
              accept={photoTypes.join(',')}
              className="sr-only"
              onChange={(event) => {
                const file = event.target.files?.[0] ?? null
                event.target.value = ''
                if (file) {
                  setPhoto(file)
                  setOptions((current) => ({ ...current, cover: null }))
                }
              }}
            />
          </label>
          {photo && (
            <Button
              variant="icon"
              aria-label="Remove photo"
              disabled={busy}
              onClick={() => setPhoto(null)}
            >
              <Close size={14} />
            </Button>
          )}
        </div>
        {error}
        <footer className="flex items-center justify-end gap-2 border-t border-line/80 pt-4">
          <Button
            variant="text"
            className="mr-auto min-h-9 rounded-lg px-1.5 text-muted enabled:hover:bg-soft enabled:hover:text-ink enabled:hover:no-underline"
            disabled={disabled}
            onClick={() => create(true)}
            aria-label="Add and open"
            aria-keyshortcuts="Control+Enter Meta+Enter"
          >
            Add and open{' '}
            <kbd className="hidden px-1 py-0.5 font-sans text-[11px] sm:inline">
              {formatForDisplay('Mod+Enter')}
            </kbd>
          </Button>
          <Button type="submit" disabled={disabled}>
            {busy ? 'Adding…' : 'Add card'} <Enter size={15} />
          </Button>
        </footer>
      </form>
    </Modal>
  )
}
