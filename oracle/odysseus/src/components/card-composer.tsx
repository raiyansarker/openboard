import { matchesKeyboardEvent } from '@tanstack/react-hotkeys'
import { Textarea } from '@ui-sdk/react/textarea'
import { type Ref, useEffect, useRef, useState } from 'react'
import { focusItem } from '../client/board-navigation'
import { isSubmitKey } from '../client/shortcuts'
import { noFilter, useWorkspace } from '../client/workspace'
import { Enter } from './icons'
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
      placeholder="What needs to be done?"
      aria-label="Card title"
      aria-keyshortcuts="Enter Shift+Enter Escape Meta+Enter Control+Enter"
      className={
        cancel
          ? 'field-sizing-content max-h-36 min-h-10 flex-1 resize-none rounded-none border-0 bg-transparent p-0 font-account leading-5 font-[590] tracking-[-0.014em] caret-accent placeholder:font-normal placeholder:text-muted focus:ring-0 md:text-[15px]'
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
  const { submit, setFilter, show } = useWorkspace()
  const { run, busy, error } = useOperation()
  const input = useRef<HTMLTextAreaElement>(null)
  const [title, setTitle] = useState('')
  const opener = useRef<HTMLElement | null>(null)
  const disabled = busy || !title.trim()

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
    if (disabled) return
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
        if (change.kind === 'card.put') {
          document.querySelector(`[data-card-id="${change.card.id}"]`)?.scrollIntoView({
            block: 'nearest',
            inline: 'nearest',
          })
        }
      })
    })
  }

  return (
    <form
      className="card-surface shrink-0 scroll-mb-3 transition-shadow focus-within:border-accent/50 focus-within:shadow-float focus-within:ring-2 focus-within:ring-accent/10"
      onSubmit={(event) => {
        event.preventDefault()
        save('add')
      }}
      onBlur={(event) => {
        if (!title.trim() && !event.currentTarget.contains(event.relatedTarget)) close()
      }}
    >
      <div className="flex px-3 pt-2 pb-0.5">
        <CardTitleInput
          ref={input}
          value={title}
          change={setTitle}
          busy={busy}
          submit={(open) => save(open ? 'open' : 'again')}
          cancel={cancel}
        />
      </div>
      <div className="flex items-center justify-between rounded-b-[14px] border-t border-ink/5 bg-[color-mix(in_srgb,var(--list-color)_15%,white)] p-1.5">
        <Button
          variant="text"
          className="min-h-8 rounded-lg px-2 text-muted enabled:hover:bg-ink/5 enabled:hover:text-ink enabled:hover:no-underline pointer-coarse:min-h-10"
          onClick={cancel}
          disabled={busy}
          title="Cancel (Esc)"
        >
          Cancel
        </Button>
        <Button
          type="submit"
          disabled={disabled}
          aria-label="Add card"
          title="Enter adds another card. Shift + Enter starts a new line."
          className="min-h-8 rounded-lg px-2.5 py-1"
        >
          {busy ? 'Adding…' : 'Add card'} <Enter size={14} />
        </Button>
      </div>
      {error && <div className="px-3 py-2">{error}</div>}
    </form>
  )
}
