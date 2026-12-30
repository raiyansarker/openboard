import { useMutation } from '@tanstack/react-query'
import { useState } from 'react'
import type { Card, CardFields } from '../api'
import type { Submit } from '../board-events'
import { Dialog } from '../dialog'
import { Confirm } from '../confirm'
import { CardOptions, labelError, type Roster } from './card-fields'
import { Checklist } from './checklist'
import { DocumentBody, fromText, invalidDocument, type Document } from './document'
import { RichEditor } from './rich-editor'
import { Trash } from './icons'
import './card-editor.css'

type Draft = Omit<CardFields, 'description'> & { description: Document }
const fields: Record<keyof Draft, string> = {
  title: 'Title',
  description: 'Description',
  completed: 'Status',
  checklist: 'Checklist',
  labels: 'Labels',
  cover: 'Cover',
  dueDate: 'Due date',
  assigneeId: 'Assignee',
}

function editable(card: Card): Draft {
  const {
    title,
    description,
    descriptionDoc,
    completed,
    checklist,
    labels,
    cover,
    dueDate,
    assigneeId,
  } = card
  return {
    title,
    description: descriptionDoc ?? fromText(description),
    completed,
    checklist,
    labels,
    cover,
    dueDate,
    assigneeId,
  }
}

function changes(base: Draft, draft: Draft) {
  const keys = (Object.keys(fields) as (keyof Draft)[]).filter(
    (key) => JSON.stringify(base[key]) !== JSON.stringify(draft[key]),
  )
  const patch: Partial<Draft> = Object.fromEntries(keys.map((key) => [key, draft[key]]))
  return { keys, patch }
}

function preview(value: Draft, key: keyof Draft, roster: Roster) {
  switch (key) {
    case 'description':
      return <DocumentBody document={value.description} />
    case 'completed':
      return value.completed ? 'Completed' : 'Open'
    case 'labels':
      return value.labels.map((label) => label.name + ' (' + label.color + ')').join(', ') || 'None'
    case 'checklist':
      return (
        value.checklist.map((item) => (item.done ? '✓ ' : '○ ') + item.text).join('\n') || 'Empty'
      )
    case 'assigneeId':
      return (
        roster.data?.find((person) => person.id === value.assigneeId)?.name ??
        (value.assigneeId ? 'Unavailable member' : 'Unassigned')
      )
    default:
      return value[key] ?? 'None'
  }
}

export default function CardEditor({
  card,
  submit,
  roster,
  close,
}: {
  card: Card
  submit: Submit
  roster: Roster
  close: () => void
}) {
  const [base, setBase] = useState(card)
  const [draft, setDraft] = useState(() => editable(card))
  const [confirm, setConfirm] = useState<'delete' | 'discard'>()
  const initial = editable(base)
  const { keys, patch } = changes(initial, draft)
  const dirty = keys.length > 0
  const stale = card.version !== base.version
  const latest = editable(card)
  const remote = changes(initial, latest).keys
  const overlaps = remote.filter(
    (key) => keys.includes(key) && JSON.stringify(latest[key]) !== JSON.stringify(draft[key]),
  )
  const save = useMutation({
    mutationFn: () =>
      submit({ type: 'card.update', id: base.id, version: base.version, fields: patch }),
    onSuccess: close,
  })
  const remove = useMutation({
    mutationFn: () => submit({ type: 'card.delete', id: card.id }),
    onSuccess: close,
  })
  const busy = save.isPending || remove.isPending
  const valid =
    !!draft.title.trim() &&
    draft.checklist.every((item) => !!item.text.trim()) &&
    !labelError(draft.labels) &&
    !invalidDocument(draft.description)
  const ready = !busy && dirty && valid && !stale
  function merge(keepMine: boolean) {
    const edits = { ...patch }
    if (!keepMine) for (const key of overlaps) delete edits[key]
    setBase(card)
    setDraft({ ...latest, ...edits })
    save.reset()
  }
  function dismiss() {
    if (busy) return
    if (dirty) setConfirm('discard')
    else close()
  }
  return (
    <>
      <Dialog className="card-dialog" title="Card details" busy={busy} onClose={dismiss}>
        <form
          className="edit-form"
          onSubmit={(event) => {
            event.preventDefault()
            if (ready) save.mutate()
          }}
        >
          <fieldset className="card-draft" disabled={busy}>
            <label>
              Title
              <textarea
                required
                rows={2}
                maxLength={240}
                value={draft.title}
                onChange={(event) => setDraft({ ...draft, title: event.currentTarget.value })}
              />
            </label>
            <label className="complete-field">
              <input
                type="checkbox"
                checked={draft.completed}
                onChange={(event) => setDraft({ ...draft, completed: event.currentTarget.checked })}
              />
              Completed
            </label>
            <RichEditor
              key={base.version}
              label="Description"
              value={draft.description}
              disabled={busy}
              roster={roster}
              onChange={(description) => setDraft((current) => ({ ...current, description }))}
            />
            <Checklist
              items={draft.checklist}
              onChange={(checklist) => setDraft({ ...draft, checklist })}
            />
            <CardOptions
              value={draft}
              onChange={(changes) => setDraft({ ...draft, ...changes })}
              disabled={busy}
              roster={roster}
            />
          </fieldset>
          {stale && !busy && (
            <div className="card-conflict" role="status">
              <b>This card changed while you were editing.</b>
              {remote.map((key) => (
                <div key={key}>
                  <strong>Latest {fields[key].toLowerCase()}</strong>
                  <div>{preview(latest, key, roster)}</div>
                  {overlaps.includes(key) && (
                    <>
                      <strong>Your draft</strong>
                      <div>{preview(draft, key, roster)}</div>
                    </>
                  )}
                </div>
              ))}
              {overlaps.length > 0 ? (
                <p>
                  Choose which version to keep for the overlapping fields. Your other changes will
                  stay in the draft.
                </p>
              ) : (
                <p>Bring the latest changes into your draft before saving.</p>
              )}
              <button type="button" onClick={() => merge(false)}>
                {overlaps.length ? 'Use latest edits' : 'Update draft'}
              </button>
              {overlaps.length > 0 && (
                <button type="button" className="quiet" onClick={() => merge(true)}>
                  Keep my edits
                </button>
              )}
            </div>
          )}
          {save.error && !stale && <p role="alert">{save.error.message}</p>}
          <div className="toolbar">
            <button
              type="button"
              className="quiet remove"
              onClick={() => setConfirm('delete')}
              disabled={busy || stale}
            >
              <Trash /> Delete card
            </button>
            <button type="button" className="quiet" disabled={busy} onClick={dismiss}>
              {dirty ? 'Cancel' : 'Close'}
            </button>
            <button disabled={!ready}>{save.isPending ? 'Saving…' : 'Save changes'}</button>
          </div>
        </form>
      </Dialog>
      {confirm === 'discard' && (
        <Confirm
          title="Discard changes?"
          danger
          action="Discard"
          onCancel={() => setConfirm(undefined)}
          onConfirm={close}
          busy={false}
          error={null}
        >
          <p>You have unsaved changes to “{draft.title.trim() || card.title}”.</p>
        </Confirm>
      )}
      {confirm === 'delete' && (
        <Confirm
          title="Delete card?"
          danger
          action="Delete card"
          disabled={stale}
          onCancel={() => {
            remove.reset()
            setConfirm(undefined)
          }}
          onConfirm={() => remove.mutate()}
          busy={remove.isPending}
          error={remove.error}
        >
          <p>“{card.title}” and its discussion will be permanently deleted.</p>
          {stale && <p role="alert">This card changed. Cancel to review the latest edits.</p>}
        </Confirm>
      )}
    </>
  )
}
