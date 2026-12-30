import { useMutation } from '@tanstack/react-query'
import { useEffect, useId, useRef, useState } from 'react'
import type { BoardList } from '../api'
import type { Submit } from '../board-events'
import { ChevronRight, Enter, Plus } from './icons'

import { CardOptions, labelError, noDetails, type Roster } from './card-fields'

export function CardComposer({
  list,
  submit,
  roster,
}: {
  list: BoardList
  submit: Submit
  roster: Roster
}) {
  const [expanded, setExpanded] = useState(false)
  const [details, setDetails] = useState(noDetails)
  const issue = labelError(details.labels)
  const detailId = useId()
  const [open, setOpen] = useState(false)
  const [title, setTitle] = useState('')
  const trigger = useRef<HTMLButtonElement>(null)
  const field = useRef<HTMLTextAreaElement>(null)
  const help = useId()
  const create = useMutation({
    mutationFn: (value: string) =>
      submit({ type: 'card.create', listId: list.id, title: value, ...details }),
    onSuccess: () => {
      setTitle('')
      setDetails(noDetails)
      setExpanded(false)
      requestAnimationFrame(() => {
        field.current?.focus()
        field.current?.form?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
      })
    },
  })

  useEffect(() => {
    if (open) field.current?.focus()
  }, [open])

  function cancel() {
    if (create.isPending) return
    setOpen(false)
    setTitle('')
    setDetails(noDetails)
    setExpanded(false)
    create.reset()
    requestAnimationFrame(() => trigger.current?.focus())
  }

  if (!open) {
    return (
      <button
        type="button"
        ref={trigger}
        className="add-card"
        aria-label={'Add a card to ' + list.title}
        onClick={() => setOpen(true)}
      >
        <Plus /> Add a card
      </button>
    )
  }

  return (
    <form
      className="card-composer"
      aria-label={'New card in ' + list.title}
      aria-busy={create.isPending}
      onSubmit={(event) => {
        event.preventDefault()
        if (title.trim() && !issue && !create.isPending) create.mutate(title.trim())
      }}
      onKeyDown={(event) => {
        if (event.key === 'Escape' && !event.nativeEvent.isComposing) {
          event.preventDefault()
          cancel()
        }
      }}
    >
      <textarea
        ref={field}
        placeholder="What needs doing?"
        aria-label="Card title"
        aria-describedby={help}
        value={title}
        readOnly={create.isPending}
        rows={3}
        required
        maxLength={240}
        onChange={(event) => setTitle(event.currentTarget.value)}
        onKeyDown={(event) => {
          if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
            event.preventDefault()
            if (!event.repeat) event.currentTarget.form?.requestSubmit()
          }
        }}
      />
      <div className="composer-help" id={help}>
        <span>Shift + Enter for a new line</span>
        <span>{title.length}/240</span>
      </div>
      <button
        type="button"
        className="toggle-details quiet"
        disabled={create.isPending}
        aria-expanded={expanded}
        aria-controls={detailId}
        onClick={() => setExpanded(!expanded)}
      >
        <ChevronRight size={14} /> Card details
      </button>
      <div id={detailId} hidden={!expanded}>
        <CardOptions
          value={details}
          onChange={(patch) => setDetails({ ...details, ...patch })}
          roster={roster}
          disabled={create.isPending}
        />
      </div>
      {!expanded && issue && <span className="field-hint">{issue}</span>}
      {create.error && <p role="alert">{create.error.message}</p>}
      <div className="composer-actions">
        <button type="submit" disabled={create.isPending || !title.trim() || !!issue}>
          {create.isPending ? (
            'Adding…'
          ) : (
            <>
              Add card <Enter size={14} />
            </>
          )}
        </button>
        <button
          type="button"
          className="quiet"
          onClick={cancel}
          disabled={create.isPending}
          title="Cancel (Esc)"
        >
          Cancel
        </button>
      </div>
    </form>
  )
}
