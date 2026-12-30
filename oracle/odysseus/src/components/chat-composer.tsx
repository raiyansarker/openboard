import { useLayoutEffect, useRef, useState } from 'react'
import type { Person } from '../client/use-board-roster'
import { useWorkspace } from '../client/workspace'
import { editMentions, mentionQuery } from '../domain/chat-mentions'
import type { ChatMention } from '../domain/model'
import { Send } from './icons'
import { useMentionPicker } from './mentions'

export function ChatComposer({ open }: { open: boolean }) {
  const { sendChat, status } = useWorkspace()
  const [text, setText] = useState('')
  const [mentions, setMentions] = useState<ChatMention[]>([])
  const [caret, setCaret] = useState<number>()
  const input = useRef<HTMLTextAreaElement>(null)
  const dismissedCaret = useRef<number | undefined>(undefined)
  const pendingCaret = useRef<number | undefined>(undefined)
  useLayoutEffect(() => {
    const position = pendingCaret.current
    if (position === undefined) return
    pendingCaret.current = undefined
    input.current?.focus()
    input.current?.setSelectionRange(position, position)
  })

  const live = status === 'live'
  const token =
    open && live && caret !== undefined ? mentionQuery(text, caret, mentions) : undefined
  const picker = useMentionPicker({
    query: token?.query,
    remaining: token ? 500 - text.length + token.end - token.start : 0,
    select,
    dismiss: () => {
      dismissedCaret.current = caret
      setCaret(undefined)
    },
  })

  function change(next: string, position: number) {
    dismissedCaret.current = undefined
    setMentions(editMentions(text, next, position, mentions))
    setText(next)
    setCaret(position)
  }

  function select(person: Person) {
    if (!token) return
    const { start, end } = token
    const label = '@' + person.name
    const suffix = text.slice(end)
    const length = start + label.length + suffix.length
    if (length > 500) return
    const value = length < 500 && !/^\s/.test(suffix) ? label + ' ' : label
    const position = start + value.length
    change(text.slice(0, start) + value + suffix, position)
    const hit = { memberId: person.id, start, end: start + label.length }
    setMentions((current) => [...current, hit].toSorted((a, b) => a.start - b.start))
    pendingCaret.current = position
  }

  return (
    <form
      className="relative mx-4 mt-auto mb-4 flex items-end gap-1 rounded-2xl border border-white/15 bg-black/20 p-2 focus-within:border-white/45"
      onSubmit={(event) => {
        event.preventDefault()
        if (!live || !sendChat(text, mentions)) return
        setText('')
        setMentions([])
        setCaret(undefined)
        input.current?.focus()
      }}
    >
      {picker.menu}
      <textarea
        ref={input}
        rows={1}
        aria-label="Message"
        aria-autocomplete="list"
        aria-controls={picker.listId}
        aria-activedescendant={picker.activeId}
        className="max-h-32 min-h-9 min-w-0 flex-1 resize-none border-0 bg-transparent px-1.5 py-2 text-base leading-5 outline-none placeholder:text-muted focus:ring-0 md:text-[15px] [field-sizing:content]"
        maxLength={500}
        placeholder={live ? 'Message the board…' : 'Waiting for connection…'}
        value={text}
        onChange={({ currentTarget }) => change(currentTarget.value, currentTarget.selectionStart)}
        onSelect={({ currentTarget }) => {
          const pos = currentTarget.selectionStart
          // Escape can dispatch a selection event without moving the caret.
          if (pos === dismissedCaret.current && pos === currentTarget.selectionEnd) return
          dismissedCaret.current = undefined
          setCaret(pos === currentTarget.selectionEnd ? pos : undefined)
        }}
        onBlur={() => setCaret(undefined)}
        onKeyDown={(event) => {
          if (event.nativeEvent.isComposing || picker.keyDown(event)) return
          if (event.key !== 'Enter' || event.shiftKey) return
          event.preventDefault()
          event.currentTarget.form?.requestSubmit()
        }}
        disabled={!live}
      />
      <button
        type="submit"
        aria-label="Send message"
        disabled={!live || !text.trim()}
        className="grid size-9 shrink-0 place-items-center rounded-full bg-white text-charcoal hover:bg-neutral-200 disabled:bg-line disabled:text-muted disabled:opacity-100"
      >
        <Send size={19} />
      </button>
    </form>
  )
}
