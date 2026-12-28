import { useEffect, useRef, useState } from 'react'
import { focusItem } from '../client/board-navigation'
import { noFilter, useWorkspace } from '../client/workspace'
import { listPalette } from '../domain/model'
import { Close, Enter } from './icons'
import { useOperation } from './primitives'
import { Button } from './ui'

export function CardComposer({ listId, close }: { listId: string; close: () => void }) {
  const { submit, setFilter, lists } = useWorkspace()
  const { run, busy, error } = useOperation()
  const input = useRef<HTMLTextAreaElement>(null)
  const [title, setTitle] = useState('')
  const opener = useRef<HTMLElement | null>(null)
  const list = lists.find((entry) => entry.id === listId)

  useEffect(() => {
    if (!opener.current && document.activeElement instanceof HTMLElement)
      opener.current = document.activeElement
    input.current?.focus({ preventScroll: true })
    input.current?.form?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }, [])

  function cancel() {
    close()
    const previous = opener.current
    if (previous?.isConnected && previous !== document.body) previous.focus()
    else input.current?.closest('section')?.querySelector<HTMLElement>('[data-new-card]')?.focus()
  }

  function save(repeat: boolean) {
    if (!title.trim() || busy) return
    void run(async () => {
      const { change } = await submit({ type: 'card.create', listId, title })
      setFilter(noFilter)
      if (!repeat || document.activeElement !== input.current) {
        const form = input.current?.form
        close()
        if (
          !repeat &&
          change.kind === 'card.put' &&
          form &&
          (document.activeElement === document.body || form.contains(document.activeElement))
        ) {
          requestAnimationFrame(() => focusItem({ type: 'card', id: change.card.id }))
        }
        return
      }
      setTitle('')
      requestAnimationFrame(() => {
        input.current?.form?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
      })
    })
  }

  return (
    <form
      className="shrink-0 rounded-xl border border-line border-l-3 bg-white p-2 shadow-card focus-within:border-accent/60 focus-within:ring-2 focus-within:ring-accent/10"
      style={{ borderLeftColor: list ? listPalette[list.color] : undefined }}
      onSubmit={(event) => {
        event.preventDefault()
        save(false)
      }}
      onBlur={(event) => {
        if (!title.trim() && !event.currentTarget.contains(event.relatedTarget)) close()
      }}
    >
      <div className="flex items-end gap-1">
        <textarea
          ref={input}
          rows={1}
          placeholder="Card title"
          aria-label="Card title"
          className="field-sizing-content max-h-36 min-h-8 flex-1 resize-none rounded-md border-0 px-1.5 py-1.5 leading-5 shadow-none focus:ring-0"
          required
          readOnly={busy}
          maxLength={240}
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          onKeyDown={(event) => {
            if (event.nativeEvent.isComposing) return
            if (event.key === 'Escape' && !busy) cancel()
            if (event.key === 'Enter' && !event.shiftKey) {
              event.preventDefault()
              save(true)
            }
          }}
        />
        <Button
          variant="icon"
          disabled={busy}
          onClick={cancel}
          aria-label="Cancel"
          title="Cancel (Esc)"
        >
          <Close size={16} />
        </Button>
        <Button
          type="submit"
          disabled={busy || !title.trim()}
          aria-label="Add card"
          title="Add card (Enter)"
          className="min-h-8 gap-1 rounded-lg px-2 py-1"
        >
          Add <Enter size={13} />
        </Button>
      </div>
      <p className="mt-1 hidden flex-wrap items-center gap-x-3 px-1 text-[11px] text-muted md:flex">
        <span>Enter adds and keeps the field ready</span>
        <span>Shift + Enter starts a line</span>
        <span>Esc closes</span>
      </p>
      {error}
    </form>
  )
}
