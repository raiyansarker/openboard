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
    dismiss: () => setCaret(undefined),
  })

  function change(next: string, position: number) {
    setMentions(editMentions(text, next, position, mentions))
    setText(next)
    setCaret(position)
  }

  function insert(start: number, end: number, value: string, person?: Person) {
    const next = text.slice(0, start) + value + text.slice(end)
    if (next.length > 500) return
    const position = start + value.length
    change(next, position)
    if (person) {
      const hit = { memberId: person.id, start, end: start + 1 + person.name.length }
      setMentions((current) => [...current, hit].toSorted((a, b) => a.start - b.start))
    }
    pendingCaret.current = position
  }

  function select(person: Person) {
    if (!token) return
    const label = '@' + person.name
    const space =
      text.length - (token.end - token.start) + label.length < 500 &&
      !/^\s/.test(text.slice(token.end))
    insert(token.start, token.end, label + (space ? ' ' : ''), person)
  }

  return (
    <form
      className="relative mx-4 mt-auto mb-4 flex items-end gap-1 rounded-2xl border border-transparent bg-soft p-2.5 focus-within:border-accent/50 focus-within:bg-white focus-within:ring-2 focus-within:ring-accent/10"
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
        className="max-h-32 min-h-9 min-w-0 flex-1 resize-none border-0 bg-transparent px-1.5 py-2 text-base leading-5 outline-none focus:ring-0 md:text-sm [field-sizing:content]"
        maxLength={500}
        placeholder={live ? 'Message the board…' : 'Waiting for connection…'}
        value={text}
        onChange={({ currentTarget }) => change(currentTarget.value, currentTarget.selectionStart)}
        onSelect={({ currentTarget }) => {
          const pos = currentTarget.selectionStart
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
        type="button"
        aria-label="Mention a member"
        disabled={!live || text.length >= 500}
        className="grid size-9 shrink-0 place-items-center rounded-full text-lg font-medium text-muted hover:bg-violet-50 hover:text-accent"
        onMouseDown={(event) => event.preventDefault()}
        onClick={() => {
          const el = input.current
          if (!el) return
          const start = el.selectionStart
          insert(start, el.selectionEnd, start && !/\s$/.test(text.slice(0, start)) ? ' @' : '@')
        }}
      >
        @
      </button>
      <button
        type="submit"
        aria-label="Send message"
        disabled={!live || !text.trim()}
        className="grid size-9 shrink-0 place-items-center rounded-full bg-charcoal text-white hover:bg-accent disabled:bg-line disabled:text-muted"
      >
        <Send size={19} />
      </button>
    </form>
  )
}
