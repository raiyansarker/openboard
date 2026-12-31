import { formatForDisplay, matchesKeyboardEvent, useHotkeys } from '@tanstack/react-hotkeys'
import { useLayoutEffect, useRef, useState } from 'react'
import { newId } from '../client/id'
import { submitOnShortcut } from '../client/shortcuts'
import { preparePhoto, usePhotoPreview, usePhotos } from '../client/use-photos'
import { matches, useWorkspace } from '../client/workspace'
import { cardAssignees, type Card } from '../domain/model'
import { can } from '../domain/permissions'
import { fromPlainText, photoPath, plainText } from '../domain/rich-text'
import { AssigneePicker } from './assignee-picker'
import { errorText } from '../client/api'
import { CardHeader, CardBody } from './card-sheet'
import { CoverPicker, DueDate, fieldButton, LabelPicker, SelectedLabels } from './card-fields'
import { Checklist } from './checklist'
import { Discussion } from './discussion'
import { AlignLeft, CheckboxChecked, Archive, LinkIcon, MoveHorizontal, Trash } from './icons'
import { useOperation } from './primitives'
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
    assigneeIds: cardAssignees(card),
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
  const { board, cards, filter, show, notify, notice, submit, lists, singleKeys, viewer } =
    useWorkspace()
  const { busy, error, run } = useOperation()
  const [draft, setDraft] = useState(card)
  const photos = usePhotos(board.id, card.id)
  const [file, setFile] = useState<File | null>(null)
  const preview = usePhotoPreview(file)
  const photo = preview || (draft.photoCover ? photoPath(board.id, card.id, draft.photoCover) : '')
  const [addingChecklist, setAddingChecklist] = useState(false)
  const checklistTrigger = useRef<HTMLButtonElement>(null)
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
  const close = () => show(null)
  const changed =
    !!file || JSON.stringify(content(draft)) !== JSON.stringify(content(card)) || !!item.trim()
  const conflict = draft.version !== card.version
  const siblings = cards.filter((other) => other.listId === card.listId && matches(other, filter))
  const index = siblings.findIndex((other) => other.id === card.id)
  const lines = item
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
  const itemError =
    lines.length + draft.checklist.length > 50
      ? `Only ${50 - draft.checklist.length} more items fit in this checklist.`
      : lines.some((line) => line.length > 240)
        ? 'Keep each item within 240 characters.'
        : ''
  const locked = !!itemError || busy || photos.preparing || conflict || !draft.title.trim()

  function hasPendingMessage() {
    const pending = sheet.current?.querySelector<HTMLElement>('[data-unsent]')
    if (!pending) return false
    setComments(true)
    notify('Post or clear your message before leaving this card.')
    requestAnimationFrame(() => pending.querySelector<HTMLElement>('[role=textbox]')?.focus())
    return true
  }

  function archive() {
    if (locked || hasPendingMessage()) return
    if (changed) {
      notify('Save changes before archiving this card.')
      return
    }
    void run(async () => {
      const { change } = await submit({ type: 'card.archive', id: card.id, version: card.version })
      if (change.kind !== 'card.put') return
      close()
      notify('Card archived', () => {
        void submit({ type: 'card.restore', id: card.id, version: change.card.version }).catch(
          (error) => notify(errorText(error)),
        )
      })
    })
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

  function withNewItems() {
    return [...draft.checklist, ...lines.map((text) => ({ id: newId(), text, done: false }))]
  }

  function save(move = false) {
    if (locked || hasPendingMessage() || !form.current?.reportValidity()) return
    void run(async () => {
      if (changed) {
        const files = photos.uploads(draft.descriptionDoc)
        const fields = { ...content(draft), checklist: withNewItems() }
        if (file) {
          fields.photoCover = newId()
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
        // Let the editor dismiss mention suggestions before leaving the field.
        if (target.isContentEditable && target.hasAttribute('aria-controls')) return
        // Escape leaves the rich editor first, so arrows can browse the sheet.
        if (!target.isContentEditable || !matchesKeyboardEvent(event.nativeEvent, 'Escape')) return
        event.preventDefault()
        event.stopPropagation()
        event.currentTarget.focus({ preventScroll: true })
      }}
      className="flex h-full min-h-0 flex-col bg-soft outline-none focus-visible:outline-none"
    >
      <CardHeader
        card={card}
        lists={lists}
        siblings={siblings}
        index={index}
        browse={browse}
        locked={locked}
        changed={changed}
        comments={comments}
        setComments={setComments}
      >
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
      </CardHeader>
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
          <CardBody photo={photo} cover={draft.cover}>
            {' '}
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
            <fieldset className="flex min-w-0 flex-wrap items-center gap-2">
              <legend className="sr-only">Card properties</legend>
              <AssigneePicker
                compact
                value={cardAssignees(draft)}
                change={(assigneeIds) => setDraft({ ...draft, assigneeIds })}
              />
              <DueDate
                completed={draft.completed}
                value={draft.dueDate}
                setValue={(dueDate) => setDraft({ ...draft, dueDate })}
              />
              <LabelPicker
                selected={draft.labels}
                change={(labels) => setDraft({ ...draft, labels })}
              />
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
              {!draft.checklist.length && !addingChecklist && (
                <button
                  type="button"
                  ref={checklistTrigger}
                  className={fieldButton}
                  onClick={() => setAddingChecklist(true)}
                >
                  <CheckboxChecked size={15} /> Checklist
                </button>
              )}
              <SelectedLabels
                selected={draft.labels}
                change={(labels) => setDraft({ ...draft, labels })}
              />
            </fieldset>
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
            {(draft.checklist.length > 0 || addingChecklist) && (
              <Checklist
                items={draft.checklist}
                text={item}
                error={itemError}
                count={lines.length}
                editing={addingChecklist}
                edit={setAddingChecklist}
                setText={setItem}
                setItems={(checklist) => setDraft({ ...draft, checklist })}
                cancel={() => {
                  setItem('')
                  setAddingChecklist(false)
                  if (!draft.checklist.length)
                    requestAnimationFrame(() => checklistTrigger.current?.focus())
                }}
                add={() => {
                  const checklist = withNewItems()
                  setDraft({ ...draft, checklist })
                  setItem('')
                  if (checklist.length === 50) setAddingChecklist(false)
                }}
              />
            )}
          </CardBody>
          {conflict && (
            <div role="alert" className="bg-orange-50 px-5 py-2.5 text-[13px] text-orange-900">
              Someone else edited this card. Copy any changes you want to keep before reloading.{' '}
              <Button
                variant="text"
                onClick={() => {
                  photos.reset()
                  setFile(null)
                  setDraft(card)
                  setAddingChecklist(false)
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
          <footer className="flex shrink-0 items-center gap-1 bg-soft px-2 py-3 sm:gap-2 md:px-5">
            {can(viewer.role, 'card.archive') && (
              <Button
                variant="icon"
                className="w-auto gap-1.5 rounded-full bg-white px-2 text-xs shadow-card sm:px-3"
                aria-label="Archive card"
                title="Archive card"
                disabled={locked}
                onClick={archive}
              >
                <Archive size={16} />
                <span className="hidden sm:inline">Archive</span>
              </Button>
            )}
            {can(viewer.role, 'card.delete') && (
              <Button
                variant="danger"
                className="rounded-full bg-white shadow-card"
                aria-label="Delete card"
                onClick={() => show({ kind: 'delete-card', id: card.id })}
              >
                <Trash size={16} />
              </Button>
            )}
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
          className="min-h-0 min-w-0 max-sheet:data-[hidden=true]:hidden"
        >
          <Discussion card={card} openComments={openComments} />
        </div>
      </div>
    </div>
  )
}
