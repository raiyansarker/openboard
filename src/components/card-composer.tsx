import { matchesKeyboardEvent } from '@tanstack/react-hotkeys'
import { Textarea } from '@ui-sdk/react/textarea'
import { type Ref, useEffect, useRef, useState } from 'react'
import { focusItem } from '../client/board-navigation'
import { isSubmitKey } from '../client/shortcuts'
import { noFilter, useWorkspace } from '../client/workspace'
import { listPalette } from '../domain/model'
import { Close, Enter } from './icons'
import { useOperation } from './primitives'
import { Button } from './ui'

export function CardTitleInput({
  ref,
  value,
  change,
  busy,
  submit,
  cancel,
}: {
  ref?: Ref<HTMLTextAreaElement>
  value: string
  change: (value: string) => void
  busy: boolean
  submit: (open: boolean) => void
  cancel?: () => void
}) {
  return (
    <Textarea
      ref={ref}
      data-focus
      rows={1}
      placeholder={cancel ? 'Card title' : 'What needs to be done?'}
      aria-label="Card title"
      aria-keyshortcuts="Enter Shift+Enter Escape Meta+Enter Control+Enter"
      className={
        cancel
          ? 'field-sizing-content max-h-36 min-h-8 flex-1 resize-none rounded-md border-0 px-1 py-1.5 leading-5 font-medium shadow-none focus:ring-0'
          : 'field-sizing-content max-h-36 min-h-16 resize-none rounded-none border-0 px-0 py-1 font-display text-xl/7 font-semibold tracking-tight caret-accent placeholder:text-stone-500 focus:ring-0 sm:text-[23px]/7'
      }
      required
      readOnly={busy}
      maxLength={240}
      value={value}
      onValueChange={change}
      onKeyDown={(event) => {
        if (event.defaultPrevented || busy) return
        const key = event.nativeEvent
        if (cancel && matchesKeyboardEvent(key, 'Escape')) {
          event.preventDefault()
          cancel()
          return
        }
        const open = isSubmitKey(key)
        if (!open && !matchesKeyboardEvent(key, 'Enter')) return
        event.preventDefault()
        if (!event.repeat) submit(open)
      }}
    />
  )
}

export function CardComposer({ listId, close }: { listId: string; close: () => void }) {
  const { submit, setFilter, lists, show } = useWorkspace()
  const { run, busy, error } = useOperation()
  const input = useRef<HTMLTextAreaElement>(null)
  const [title, setTitle] = useState('')
  const opener = useRef<HTMLElement | null>(null)
  const list = lists.find((entry) => entry.id === listId)

  useEffect(() => {
    if (!opener.current && document.activeElement instanceof HTMLElement)
      opener.current = document.activeElement
    input.current?.focus({ preventScroll: true })
    const form = input.current?.form
    if (!form) return
    const resize = new ResizeObserver(() => {
      if (form.contains(document.activeElement))
        form.scrollIntoView({ block: 'nearest', inline: 'nearest' })
    })
    resize.observe(form)
    return () => resize.disconnect()
  }, [])

  function cancel() {
    close()
    const previous = opener.current
    if (previous?.isConnected && previous !== document.body) previous.focus()
    else input.current?.closest('section')?.querySelector<HTMLElement>('[data-new-card]')?.focus()
  }

  function save(action: 'add' | 'again' | 'open') {
    if (!title.trim() || busy) return
    void run(async () => {
      const { change } = await submit({ type: 'card.create', listId, title })
      setFilter(noFilter)
      if (action !== 'again' || document.activeElement !== input.current) {
        const form = input.current?.form
        const here =
          document.activeElement === document.body || form?.contains(document.activeElement)
        close()
        if (here && action !== 'again' && change.kind === 'card.put') {
          requestAnimationFrame(() => {
            focusItem({ type: 'card', id: change.card.id })
            if (action === 'open') show({ kind: 'card', id: change.card.id })
          })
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
      className="shrink-0 scroll-mb-3 rounded-xl border border-line border-l-3 bg-white p-2.5 shadow-card focus-within:shadow-float focus-within:ring-2 focus-within:ring-ink/5"
      style={{ borderLeftColor: list ? listPalette[list.color] : undefined }}
      onSubmit={(event) => {
        event.preventDefault()
        save('add')
      }}
      onBlur={(event) => {
        if (!title.trim() && !event.currentTarget.contains(event.relatedTarget)) close()
      }}
    >
      <div className="flex items-start gap-1">
        <CardTitleInput
          ref={input}
          value={title}
          change={setTitle}
          busy={busy}
          submit={(open) => save(open ? 'open' : 'again')}
          cancel={cancel}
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
      </div>
      <div className="mt-1.5 flex items-center gap-2">
        <Button
          type="submit"
          disabled={busy || !title.trim()}
          aria-label="Add card"
          title="Enter adds another card. Shift + Enter starts a new line."
          className="min-h-8 gap-1 rounded-lg px-3 py-1"
        >
          Add <Enter size={14} />
        </Button>
        <Button
          variant="text"
          className="min-h-8 rounded-lg px-2 text-xs text-muted enabled:hover:bg-soft enabled:hover:text-ink enabled:hover:no-underline"
          onClick={() => save('open')}
          disabled={busy || !title.trim()}
          title="Add and open (⌘ or Ctrl + Enter)"
        >
          Add and open
        </Button>
      </div>
      {error}
    </form>
  )
}
