import {
  AlignLeft,
  ArrowRightLeft,
  CalendarDays,
  Image,
  ImagePlus,
  SquareCheckBig,
  Tag as TagIcon,
  Trash2,
} from 'lucide-react'
import { type ChangeEvent, useState } from 'react'
import { useWorkspace } from '../client/workspace'
import type { Card } from '../domain/model'
import { fromPlainText, maxPhotos, photoPath, photosIn, plainText } from '../domain/rich-text'
import { Checklist, CoverPicker, LabelPicker } from './card-fields'
import { Discussion } from './discussion'
import { ListMark, Tag, useOperation } from './primitives'
import { RichEditor } from './rich-editor'
import { Button } from './ui'

function content(card: Card) {
  const { title, labels, checklist, cover, dueDate, completed } = card
  return {
    title,
    labels,
    checklist,
    cover,
    dueDate,
    completed,
    description: card.descriptionDoc ?? card.description,
  }
}

const tools = [
  { label: 'Labels', key: 'labels', icon: TagIcon },
  { label: 'Cover', key: 'cover', icon: Image },
  { label: 'Checklist', key: 'checklist', icon: SquareCheckBig },
] as const

export default function CardEditor({ card }: { card: Card }) {
  const { board, show, submit, lists } = useWorkspace()
  const { busy, error, run } = useOperation()
  const [draft, setDraft] = useState(card)
  // Photos are held until save, so the bytes and the document that references
  // them reach the server in one request.
  const [photos, setPhotos] = useState<{ id: string; file: File }[]>([])
  const [section, setSection] = useState<'cover' | 'labels' | 'checklist' | null>(null)
  const [item, setItem] = useState('')
  const [comments, setComments] = useState(false)
  const list = lists.find((entry) => entry.id === card.listId)
  const close = () => show(null)
  const changed = JSON.stringify(content(draft)) !== JSON.stringify(content(card)) || !!item.trim()
  const conflict = draft.version !== card.version

  function withNewItem() {
    if (!item.trim() || draft.checklist.length >= 50) return draft.checklist
    return [...draft.checklist, { id: crypto.randomUUID(), text: item.trim(), done: false }]
  }

  function addPhotos(event: ChangeEvent<HTMLInputElement>) {
    const room = maxPhotos - photosIn(draft.descriptionDoc).length
    const files = [...(event.target.files ?? [])].slice(0, Math.max(0, room))
    event.target.value = ''
    if (!files.length) return
    const chosen = files.map((file) => ({ id: crypto.randomUUID(), file }))
    setPhotos((old) => [...old, ...chosen])
    setDraft((old) => ({
      ...old,
      descriptionDoc: {
        type: 'doc',
        content: [
          ...(old.descriptionDoc?.content ?? fromPlainText(old.description).content),
          ...chosen.map(({ id }) => ({ type: 'image' as const, attrs: { id, alt: '' } })),
        ],
      },
    }))
  }

  function save(move = false) {
    if (conflict || busy) return
    void run(async () => {
      if (changed) {
        await submit(
          {
            type: 'card.update',
            id: card.id,
            version: draft.version,
            fields: { ...content(draft), checklist: withNewItem() },
          },
          photos,
        )
        setPhotos([])
      }
      show(move ? { kind: 'move', id: card.id } : null)
    })
  }

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex h-12 shrink-0 items-center gap-1 border-b border-line px-3 md:hidden">
        <Button
          variant="text"
          className="rounded-md px-2 py-1.5 text-muted aria-pressed:bg-soft aria-pressed:text-ink"
          aria-pressed={!comments}
          onClick={() => setComments(false)}
        >
          Details
        </Button>
        <Button
          variant="text"
          className="rounded-md px-2 py-1.5 text-muted aria-pressed:bg-soft aria-pressed:text-ink"
          aria-pressed={comments}
          onClick={() => setComments(true)}
        >
          Comments ({card.commentCount})
        </Button>
      </div>
      <div className="grid min-h-0 flex-1 grid-rows-1 md:grid-cols-[minmax(0,1fr)_minmax(18rem,36%)]">
        <form
          data-hidden={comments}
          className="flex min-h-0 min-w-0 flex-col max-md:data-[hidden=true]:hidden"
          onSubmit={(e) => {
            e.preventDefault()
            save()
          }}
        >
          <div className="min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain p-4 [scrollbar-width:thin] md:px-6 md:py-5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex min-w-0 items-center gap-2 text-[13px] font-medium text-muted">
                {list && <ListMark color={list.color} />}
                <span className="truncate">{list?.title}</span>
              </div>
              <Button
                variant="text"
                className="text-xs text-muted hover:text-ink"
                onClick={() => save(true)}
                disabled={busy || conflict || !draft.title.trim()}
              >
                <ArrowRightLeft size={14} />
                {changed ? 'Save and move' : 'Move card'}
              </Button>
            </div>
            <div className="flex items-start gap-2">
              <input
                className="mt-2 size-4.5 rounded-full"
                aria-label="Complete card"
                type="checkbox"
                checked={draft.completed}
                onChange={() => setDraft({ ...draft, completed: !draft.completed })}
              />
              <textarea
                aria-label="Title"
                rows={1}
                required
                maxLength={240}
                value={draft.title}
                className="field-sizing-content min-h-8 resize-none rounded-lg border-transparent bg-transparent px-1.5 py-0.5 text-lg leading-7 font-bold tracking-tight hover:bg-soft md:text-xl"
                onChange={(e) => setDraft({ ...draft, title: e.target.value })}
              />
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              {tools.map(({ key, label, icon: Icon }) => (
                <Button
                  variant="secondary"
                  className="min-h-8 gap-1.5 px-2.5 py-1 text-xs"
                  key={key}
                  aria-expanded={section === key}
                  onClick={() => setSection(section === key ? null : key)}
                >
                  {key === 'cover' && draft.cover ? (
                    <img
                      className="size-4 rounded-sm object-cover"
                      src={`/covers/${draft.cover}.svg`}
                      alt=""
                    />
                  ) : (
                    <Icon size={14} />
                  )}
                  {label}
                </Button>
              ))}
              <label className="relative flex-row items-center rounded-lg border border-line">
                <CalendarDays size={14} className="pointer-events-none absolute left-2.5" />
                <input
                  type="date"
                  max="9999-12-31"
                  aria-label="Due date"
                  className="min-h-7.5 w-auto rounded-lg border-0 bg-transparent py-1 pr-2 pl-7 text-xs font-semibold md:text-xs"
                  value={draft.dueDate ?? ''}
                  onChange={(e) => setDraft({ ...draft, dueDate: e.target.value || null })}
                />
              </label>
            </div>
            {draft.labels.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {draft.labels.map((label) => (
                  <button
                    key={label.name}
                    type="button"
                    className="rounded-lg hover:opacity-75"
                    aria-label={`Remove ${label.name}`}
                    onClick={() =>
                      setDraft({
                        ...draft,
                        labels: draft.labels.filter((x) => x.name !== label.name),
                      })
                    }
                  >
                    <Tag label={label} removable />
                  </button>
                ))}
              </div>
            )}
            {section === 'labels' && (
              <LabelPicker
                selected={draft.labels}
                add={(label) => {
                  setDraft({ ...draft, labels: [...draft.labels, label] })
                  setSection(null)
                }}
              />
            )}
            {section === 'cover' && (
              <CoverPicker
                current={draft.cover}
                choose={(cover) => {
                  setDraft({ ...draft, cover })
                  setSection(null)
                }}
              />
            )}
            <div className="space-y-2">
              <div className="flex items-center gap-1.5">
                <h3 className="flex items-center gap-1.5 text-sm font-semibold">
                  <AlignLeft size={16} />
                  Description
                </h3>
                <label className="ml-auto inline-flex cursor-pointer items-center gap-1.5 rounded-lg px-2 py-1 text-xs font-medium text-muted hover:bg-soft hover:text-ink">
                  <ImagePlus size={14} />
                  Add photo
                  <input
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    multiple
                    className="sr-only"
                    onChange={addPhotos}
                  />
                </label>
              </div>
              <RichEditor
                key={draft.version}
                label="Description"
                placeholder="Add a description…"
                photoUrl={(id) => photoPath(board.id, draft.id, id)}
                initial={draft.descriptionDoc ?? fromPlainText(draft.description)}
                onChange={(descriptionDoc) =>
                  setDraft((old) => ({
                    ...old,
                    descriptionDoc,
                    description: plainText(descriptionDoc),
                  }))
                }
              />
            </div>
            {(draft.checklist.length > 0 || section === 'checklist') && (
              <Checklist
                items={draft.checklist}
                text={item}
                setText={setItem}
                setItems={(checklist) => setDraft({ ...draft, checklist })}
                add={() => {
                  setDraft({ ...draft, checklist: withNewItem() })
                  setItem('')
                }}
              />
            )}
          </div>
          {conflict && (
            <div role="alert" className="bg-orange-50 px-5 py-2.5 text-[13px] text-orange-900">
              Someone else edited this card. Copy any changes you want to keep before reloading.{' '}
              <Button
                variant="text"
                onClick={() => {
                  setDraft(card)
                  setItem('')
                }}
              >
                Reload latest card
              </Button>
            </div>
          )}
          {error && <div className="px-5 py-2">{error}</div>}
          <footer className="flex shrink-0 items-center gap-2 border-t border-line px-4 py-3 md:px-5">
            <Button
              variant="danger"
              className="mr-auto"
              aria-label="Delete card"
              onClick={() => show({ kind: 'delete-card', id: card.id })}
            >
              <Trash2 size={16} />
            </Button>
            <Button variant="secondary" onClick={close}>
              Cancel
            </Button>
            <Button type="submit" disabled={busy || conflict || !draft.title.trim()}>
              {busy ? 'Saving…' : 'Save changes'}
            </Button>
          </footer>
        </form>
        <div
          data-hidden={!comments}
          className="min-h-0 min-w-0 border-line max-md:data-[hidden=true]:hidden md:border-l"
        >
          <Discussion card={card} />
        </div>
      </div>
    </div>
  )
}
