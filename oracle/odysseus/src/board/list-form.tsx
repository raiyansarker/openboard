import { useMutation } from '@tanstack/react-query'
import { useEffect, useRef, useState } from 'react'
import type { Submit } from '../board-events'
import { Check, Plus } from './icons'
import { listPalette, type ListColor } from './palette'

const colors = ['gray', 'blue', 'teal', 'green', 'amber', 'orange', 'rose', 'violet'] as const

export function AddList({ submit, empty }: { submit: Submit; empty: boolean }) {
  const [open, setOpen] = useState(empty)
  const [title, setTitle] = useState('')
  const [color, setColor] = useState<ListColor>('blue')
  const trigger = useRef<HTMLButtonElement>(null)
  const field = useRef<HTMLInputElement>(null)
  const create = useMutation({
    mutationFn: () => submit({ type: 'list.create', title: title.trim(), color }),
    onSuccess: () => {
      setTitle('')
      field.current?.focus()
      requestAnimationFrame(() =>
        field.current?.scrollIntoView({ block: 'nearest', inline: 'nearest' }),
      )
    },
  })
  useEffect(() => {
    if (open) field.current?.focus()
  }, [open])

  function cancel() {
    if (create.isPending) return
    setTitle('')
    setOpen(false)
    create.reset()
    requestAnimationFrame(() => trigger.current?.focus())
  }
  if (!open)
    return (
      <button ref={trigger} className="add-list" onClick={() => setOpen(true)}>
        <Plus /> Add a list
      </button>
    )
  return (
    <form
      className="list-form"
      aria-label="Add a list"
      onSubmit={(event) => {
        event.preventDefault()
        if (title.trim() && !create.isPending) create.mutate()
      }}
      onKeyDown={(event) => {
        if (event.key === 'Escape' && !event.nativeEvent.isComposing) {
          event.preventDefault()
          cancel()
        }
      }}
    >
      <h2>{empty ? 'Create your first list' : 'New list'}</h2>
      <input
        ref={field}
        value={title}
        onChange={(event) => setTitle(event.currentTarget.value)}
        maxLength={100}
        aria-label="List name"
        required
        readOnly={create.isPending}
        placeholder="List name"
      />
      <div className="swatches" role="group" aria-label="List color">
        {colors.map((option) => (
          <button
            key={option}
            type="button"
            aria-label={option}
            title={option}
            aria-pressed={color === option}
            disabled={create.isPending}
            onClick={() => setColor(option)}
            style={{ backgroundColor: listPalette[option] }}
          >
            {color === option && <Check size={15} />}
          </button>
        ))}
      </div>
      {create.error && <p role="alert">{create.error.message}</p>}
      <div className="composer-actions">
        <button type="submit" disabled={!title.trim() || create.isPending}>
          {create.isPending ? 'Adding…' : 'Add list'}
        </button>
        <button type="button" className="quiet" onClick={cancel} disabled={create.isPending}>
          Cancel
        </button>
      </div>
    </form>
  )
}
