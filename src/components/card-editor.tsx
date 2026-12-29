import { formatForDisplay, matchesKeyboardEvent, useHotkeys } from '@tanstack/react-hotkeys'
import { useLayoutEffect, useRef, useState } from 'react'
import { submitOnShortcut } from '../client/shortcuts'
import { preparePhoto, usePhotoPreview, usePhotos } from '../client/use-photos'
import { matches, useWorkspace } from '../client/workspace'
import type { Card } from '../domain/model'
import { fromPlainText, photoPath, plainText } from '../domain/rich-text'
import { AssigneePicker } from './assignee-picker'
import { listStyle } from './board-design'
import { CoverPicker, DueDate, LabelPicker, SelectedLabels } from './card-fields'
import { Checklist } from './checklist'
import { Discussion } from './discussion'
import {
  AlignLeft,
  Calendar,
  CheckboxChecked,
  ChevronRight,
  Image,
  LinkIcon,
  MoveHorizontal,
  Plus,
  Tag as TagIcon,
  Trash,
  UserIcon,
} from './icons'
import { ListMark, useOperation } from './primitives'
import { RichEditor } from './rich-editor'
import { Button } from './ui'

function content(card: Card) {
  const { title, labels, checklist, cover, dueDate, completed } = card
  return {
    title,
    labels,
    checklist,
    cover,
    photoCover: card.photoCover,
    dueDate,
    assigneeId: card.assigneeId,
    completed,
    description: card.descriptionDoc ?? card.description,
  }
}

export default function CardEditor({
  card,
  openComments,
}: {
  card: Card
  openComments?: 'read' | 'write'
}) {
  const { board, cards, filter, show, notify, notice, submit, lists, singleKeys } = useWorkspace()
  const { busy, error, run } = useOperation()
  const [draft, setDraft] = useState(card)
  const photos = usePhotos(board.id, card.id)
  const [file, setFile] = useState<File | null>(null)
  const preview = usePhotoPreview(file)
  const photo = preview || (draft.photoCover ? photoPath(board.id, card.id, draft.photoCover) : '')
  const [addingChecklist, setAddingChecklist] = useState(false)
  const sheet = useRef<HTMLDivElement>(null)
  const form = useRef<HTMLFormElement>(null)
  const [item, setItem] = useState('')
  const [comments, setComments] = useState(!!openComments)
  const [manualLink, setManualLink] = useState('')
  const link = useRef<HTMLInputElement>(null)
  useLayoutEffect(() => {
    if (!manualLink) return
    link.current?.focus()
    link.current?.select()
  }, [manualLink])

  async function copyLink() {
    const url = new URL(`/b/${board.id}?card=${card.id}`, window.location.origin).href
    try {
      await navigator.clipboard.writeText(url)
      setManualLink('')
      notify('Card link copied')
    } catch {
      setManualLink(url)
      link.current?.select()
    }
  }
  const list = lists.find((entry) => entry.id === card.listId)
  const close = () => show(null)
  const changed =
    !!file || JSON.stringify(content(draft)) !== JSON.stringify(content(card)) || !!item.trim()
  const conflict = draft.version !== card.version
  const siblings = cards.filter((other) => other.listId === card.listId && matches(other, filter))
  const index = siblings.findIndex((other) => other.id === card.id)
  const locked = busy || photos.preparing || conflict || !draft.title.trim()

  function hasPendingMessage() {
    const pending = sheet.current?.querySelector<HTMLElement>('[data-unsent]')
    if (!pending) return false
    setComments(true)
    notify('Post or clear your message before leaving this card.')
    requestAnimationFrame(() => pending.querySelector<HTMLElement>('[role=textbox]')?.focus())
    return true
  }

  function browse(step: number) {
    const next = siblings[index + step]
    if (index < 0 || !next || locked) return
    if (changed) {
      notify('Save changes before browsing other cards.')
      return
    }
    if (hasPendingMessage()) return
    show({ kind: 'card', id: next.id, comments: comments ? 'read' : undefined })
  }

  useLayoutEffect(() => {
    if (!openComments) sheet.current?.focus({ preventScroll: true })
  }, [openComments])

  useHotkeys(
    [
      { hotkey: 'ArrowLeft', callback: () => browse(-1), options: { requireReset: true } },
      { hotkey: 'ArrowRight', callback: () => browse(1), options: { requireReset: true } },
      {
        hotkey: 'C',
        options: { enabled: singleKeys, requireReset: true },
        callback: () => {
          setComments(true)
          requestAnimationFrame(() =>
            sheet.current?.querySelector<HTMLElement>('[data-comment] [role=textbox]')?.focus(),
          )
        },
      },
    ],
    { target: sheet, ignoreInputs: true, ignoreDefaultPrevented: true },
  )

  function withNewItem() {
    if (!item.trim() || draft.checklist.length >= 50) return draft.checklist
    return [...draft.checklist, { id: crypto.randomUUID(), text: item.trim(), done: false }]
  }

  function save(move = false) {
    if (locked || hasPendingMessage() || !form.current?.reportValidity()) return
    void run(async () => {
      if (changed) {
        const files = photos.uploads(draft.descriptionDoc)
        const fields = { ...content(draft), checklist: withNewItem() }
        if (file) {
          fields.photoCover = crypto.randomUUID()
          files.push({ id: fields.photoCover, file: await preparePhoto(file) })
        }
        await submit(
          {
            type: 'card.update',
            id: card.id,
            version: draft.version,
            fields,
          },
          files,
        )
      }
      show(move ? { kind: 'move', id: card.id } : null)
    })
  }

  return (
    <div
      ref={sheet}
      data-draft={changed || photos.preparing || undefined}
      data-saving={busy || undefined}
      tabIndex={-1}
      onKeyDownCapture={(event) => {
        const target = event.target
        if (
          event.defaultPrevented ||
          !(target instanceof HTMLElement) ||
          !event.currentTarget.contains(target)
        )
          return
        // The drag sensor listens on the document. Keep these keys available
        // to it without also browsing, submitting or closing the card.
        if (event.currentTarget.querySelector('[data-reordering]')) {
          if (
            event.key === 'Escape' ||
            event.key === 'Enter' ||
            event.key.startsWith('Arrow') ||
            matchesKeyboardEvent(event.nativeEvent, 'C')
          )
            event.preventDefault()
          return
        }
        // Escape leaves the rich editor first, so arrows can browse the sheet.
        if (!target.isContentEditable || !matchesKeyboardEvent(event.nativeEvent, 'Escape')) return
        event.preventDefault()
        event.stopPropagation()
        event.currentTarget.focus({ preventScroll: true })
      }}
      className="flex h-full min-h-0 flex-col outline-none focus-visible:outline-none"
    >
      <div className="flex h-12 shrink-0 items-center gap-2 border-b border-line/80 bg-soft/80 pr-12 pl-3 sm:h-14 sm:gap-3 sm:pr-16 sm:pl-5">
        <div
          style={list ? listStyle(list) : undefined}
          className="list-heading flex min-w-0 items-center gap-2 rounded-full px-3 py-1.5 text-[13px] font-semibold ring-1 ring-ink/5"
        >
          {list && (
            <ListMark
              color={list.color}
              icon={list.icon}
              stage={{ index: lists.indexOf(list), count: lists.length }}
            />
          )}
          <span className="truncate">{list?.title}</span>
        </div>
        {index >= 0 && siblings.length > 1 && (
          <nav
            aria-label="Browse cards"
            className="flex shrink-0 items-center gap-1 rounded-full bg-white px-0.5 shadow-card"
          >
            <Button
              variant="icon"
              aria-label="Previous card"
              aria-keyshortcuts="ArrowLeft"
              title={changed ? 'Save changes before browsing' : siblings[index - 1]?.title}
              disabled={locked || changed || index === 0}
              onClick={() => browse(-1)}
            >
              <ChevronRight className="rotate-180" />
            </Button>
            <span aria-live="polite" className="text-xs font-medium tabular-nums text-muted">
              {index + 1} of {siblings.length}
            </span>
            <Button
              variant="icon"
              aria-label="Next card"
              aria-keyshortcuts="ArrowRight"
              title={changed ? 'Save changes before browsing' : siblings[index + 1]?.title}
              disabled={locked || changed || index === siblings.length - 1}
              onClick={() => browse(1)}
            >
              <ChevronRight />
            </Button>
          </nav>
        )}
        <Button
          variant="icon"
          className="ml-auto w-auto gap-1.5 rounded-full bg-white px-2 text-xs shadow-card sm:px-3"
          aria-label={changed ? 'Save and move' : 'Move card'}
          title={changed ? 'Save and move' : 'Move card'}
          onClick={() => save(true)}
          disabled={locked}
        >
          <MoveHorizontal size={16} />
          <span className="hidden sm:inline">{changed ? 'Save and move' : 'Move card'}</span>
        </Button>
      </div>
      <div className="mx-3 mt-3 flex h-11 shrink-0 items-stretch gap-1 rounded-xl bg-soft p-1 sheet:hidden">
        <button
          type="button"
          className="flex-1 rounded-[9px] text-[13px] font-semibold text-muted aria-pressed:bg-white aria-pressed:text-ink aria-pressed:shadow-card"
          aria-pressed={!comments}
          onClick={() => setComments(false)}
        >
          Details
        </button>
        <button
          type="button"
          className="flex-1 rounded-[9px] text-[13px] font-semibold text-muted aria-pressed:bg-white aria-pressed:text-ink aria-pressed:shadow-card"
          aria-pressed={comments}
          onClick={() => setComments(true)}
        >
          Comments ({card.commentCount})
        </button>
      </div>
      {notice && (
        <p
          role="status"
          className="bg-violet-50 px-4 py-2 text-[13px] font-medium text-violet-950 sm:px-6"
        >
          {notice}
        </p>
      )}
      <div className="grid min-h-0 flex-1 grid-rows-1 sheet:grid-cols-[minmax(0,1fr)_41%]">
        <form
          ref={form}
          onKeyDownCapture={submitOnShortcut}
          data-hidden={comments}
          className="flex min-h-0 min-w-0 flex-col max-sheet:data-[hidden=true]:hidden"
          onSubmit={(e) => {
            e.preventDefault()
            save()
          }}
        >
          <div className="min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain px-4 py-4 [scrollbar-width:thin] sm:px-7 sm:py-6">
            {photo ? (
              <img src={photo} alt="" className="h-28 w-full rounded-xl object-cover sm:h-36" />
            ) : (
              draft.cover && (
                <img
                  src={`/covers/${draft.cover}.svg`}
                  alt=""
                  className="h-28 w-full rounded-xl object-cover sm:h-36"
                />
              )
            )}
            <div className="flex items-start gap-2">
              <input
                className="mt-2 size-5 rounded-full border-stone-400 checked:border-success checked:bg-success"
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
                className="field-sizing-content min-h-9 resize-none rounded-lg border-transparent bg-transparent px-1 py-0.5 font-account text-xl/7 font-[680] tracking-tight hover:bg-soft focus:bg-white sm:text-[25px]/8"
                onChange={(e) => setDraft({ ...draft, title: e.target.value })}
              />
            </div>
            <dl className="grid grid-cols-[5.75rem_minmax(0,1fr)] items-center gap-x-2 gap-y-2 rounded-2xl bg-soft p-3 sm:px-4 text-[13px] sm:grid-cols-[7.5rem_minmax(0,1fr)] [&>dt]:flex [&>dt]:items-center [&>dt]:gap-2 [&>dt]:font-medium [&>dt]:text-muted">
              <dt>
                <UserIcon size={16} />
                Assignee
              </dt>
              <dd>
                <AssigneePicker
                  value={draft.assigneeId}
                  change={(assigneeId) => setDraft({ ...draft, assigneeId })}
                />
              </dd>
              <dt>
                <Calendar size={16} />
                Due date
              </dt>
              <dd className="justify-self-start">
                <DueDate
                  completed={draft.completed}
                  value={draft.dueDate}
                  setValue={(dueDate) => setDraft({ ...draft, dueDate })}
                />
              </dd>
              <dt>
                <TagIcon size={16} />
                Labels
              </dt>
              <dd className="flex min-w-0 flex-wrap items-center gap-1.5">
                <SelectedLabels
                  selected={draft.labels}
                  change={(labels) => setDraft({ ...draft, labels })}
                />
                <LabelPicker
                  selected={draft.labels}
                  change={(labels) => setDraft({ ...draft, labels })}
                />
              </dd>
              <dt>
                <Image size={16} />
                Cover
              </dt>
              <dd>
                <CoverPicker
                  current={photo ? null : draft.cover}
                  photo={photo}
                  upload={(next) => {
                    setFile(next)
                    setDraft({ ...draft, cover: null, photoCover: null })
                  }}
                  choose={(cover) => {
                    setFile(null)
                    setDraft({ ...draft, cover, photoCover: null })
                  }}
                />
              </dd>
            </dl>
            <div className="space-y-2 pt-1">
              <h3 className="flex items-center gap-2 text-sm font-semibold">
                <AlignLeft size={16} className="text-muted" />
                Description
              </h3>
              <RichEditor
                key={draft.version}
                label="Description"
                placeholder="Add a description…"
                photos={photos}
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
            {draft.checklist.length > 0 || addingChecklist ? (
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
            ) : (
              <Button
                variant="text"
                className="w-full justify-start gap-2 rounded-lg py-2 text-sm text-ink enabled:hover:bg-soft enabled:hover:no-underline"
                aria-label="Checklist"
                onClick={() => setAddingChecklist(true)}
              >
                <CheckboxChecked size={16} className="text-muted" />
                Checklist
                <Plus className="ml-auto mr-1 text-muted" />
              </Button>
            )}
          </div>
          {conflict && (
            <div role="alert" className="bg-orange-50 px-5 py-2.5 text-[13px] text-orange-900">
              Someone else edited this card. Copy any changes you want to keep before reloading.{' '}
              <Button
                variant="text"
                onClick={() => {
                  photos.reset()
                  setFile(null)
                  setDraft(card)
                  setItem('')
                }}
              >
                Reload latest card
              </Button>
            </div>
          )}
          {error && <div className="px-5 py-2">{error}</div>}
          {manualLink && (
            <label className="mx-4 mb-3 text-xs text-muted">
              Copy this link to share with organization members
              <input
                ref={link}
                readOnly
                value={manualLink}
                aria-label="Card link"
                onFocus={(e) => e.target.select()}
              />
            </label>
          )}
          <footer className="flex shrink-0 items-center gap-1 border-t border-line bg-soft/50 px-2 py-3 sm:gap-2 md:px-5">
            <Button
              variant="danger"
              className="rounded-full bg-white shadow-card"
              aria-label="Delete card"
              onClick={() => show({ kind: 'delete-card', id: card.id })}
            >
              <Trash size={16} />
            </Button>
            <Button
              variant="icon"
              className="mr-auto rounded-full bg-white shadow-card"
              aria-label="Copy card link"
              title="Copy card link for organization members"
              onClick={copyLink}
            >
              <LinkIcon size={16} />
            </Button>
            <Button variant="secondary" disabled={busy} onClick={close}>
              Cancel
            </Button>
            <Button
              type="submit"
              aria-label={busy ? 'Saving' : 'Save changes'}
              aria-keyshortcuts="Meta+Enter Control+Enter"
              disabled={locked}
            >
              {busy ? 'Saving…' : 'Save changes'}
              <kbd className="ml-1.5 hidden sm:inline rounded border-0 bg-white/10 px-1.5 py-0.5 font-sans text-[10px] font-semibold text-white/70">
                {formatForDisplay('Mod+Enter')}
              </kbd>
            </Button>
          </footer>
        </form>
        <div
          data-hidden={!comments}
          className="min-h-0 min-w-0 max-sheet:data-[hidden=true]:hidden sheet:py-3 sheet:pr-3"
        >
          <Discussion card={card} openComments={openComments} />
        </div>
      </div>
    </div>
  )
}
