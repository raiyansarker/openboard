import { useState } from 'react'
import { useWorkspace } from '../client/workspace'
import { type CheckItem, type Color, type Cover, covers, type Label } from '../domain/model'
import { CheckboxChecked, Close, Plus } from './icons'
import { Swatches, Tag } from './primitives'
import { Button } from './ui'

export function CoverPicker({
  current,
  choose,
}: {
  current: Cover | null
  choose: (cover: Cover | null) => void
}) {
  return (
    <div className="grid grid-cols-3 gap-2">
      {covers.map((cover) => (
        <button
          key={cover}
          type="button"
          aria-pressed={cover === current}
          className="overflow-hidden rounded-lg aria-pressed:ring-2 aria-pressed:ring-accent aria-pressed:ring-offset-2"
          aria-label={`Choose ${cover} cover`}
          onClick={() => choose(cover)}
        >
          <img src={`/covers/${cover}.svg`} alt="" />
        </button>
      ))}
      {current && (
        <Button variant="text" className="col-span-3 mt-1" onClick={() => choose(null)}>
          Remove cover
        </Button>
      )}
    </div>
  )
}

export function Checklist({
  items,
  setItems,
  text,
  setText,
  add,
}: {
  items: CheckItem[]
  setItems: (items: CheckItem[]) => void
  text: string
  setText: (text: string) => void
  add: () => void
}) {
  const done = items.filter((item) => item.done).length
  const percent = items.length ? (done / items.length) * 100 : 0

  function move(index: number, step: number) {
    const next = index + step
    if (next < 0 || next >= items.length) return
    const copy = [...items]
    const [item] = copy.splice(index, 1)
    if (item) copy.splice(next, 0, item)
    setItems(copy)
  }

  return (
    <fieldset className="min-w-0 rounded-2xl bg-soft p-3.5">
      <legend className="sr-only">Checklist</legend>
      <div className="mb-2 flex items-center justify-between text-[13px] font-semibold">
        <span className="flex items-center gap-1.5">
          <CheckboxChecked size={15} className="text-muted" />
          Checklist
        </span>
        <span className="text-xs font-medium text-muted tabular-nums">
          {done}/{items.length}
        </span>
      </div>
      <div
        role="progressbar"
        aria-label="Checklist progress"
        aria-valuemin={0}
        aria-valuemax={items.length}
        aria-valuenow={done}
        className="mb-2.5 h-1.5 w-full overflow-hidden rounded-full bg-white"
      >
        <div
          className="h-full rounded-full bg-accent transition-[width]"
          style={{ width: `${percent}%` }}
        />
      </div>
      <div className="flex flex-col">
        {items.map((entry, index) => (
          <div
            key={entry.id}
            className="group flex items-center gap-2 rounded-lg hover:bg-white/70 focus-within:bg-white"
          >
            <input
              type="checkbox"
              aria-label={entry.done ? `Reopen ${entry.text}` : `Complete ${entry.text}`}
              checked={entry.done}
              onChange={() =>
                setItems(items.map((x) => (x.id === entry.id ? { ...x, done: !x.done } : x)))
              }
              className="peer"
            />
            <input
              required
              value={entry.text}
              maxLength={240}
              aria-label={`Checklist item ${index + 1}`}
              aria-keyshortcuts="Alt+ArrowUp Alt+ArrowDown"
              className="min-h-8 flex-1 rounded-md border-transparent bg-transparent px-1.5 py-1 peer-checked:text-muted peer-checked:line-through md:text-[13px]"
              onChange={(e) =>
                setItems(items.map((x) => (x.id === entry.id ? { ...x, text: e.target.value } : x)))
              }
              onKeyDown={(event) => {
                if (!event.altKey || event.nativeEvent.isComposing) return
                if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return
                event.preventDefault()
                move(index, event.key === 'ArrowUp' ? -1 : 1)
              }}
            />
            <Button
              variant="icon"
              className="size-7 text-muted hover:bg-white md:opacity-0 md:group-hover:opacity-100 md:group-focus-within:opacity-100"
              aria-label={`Remove ${entry.text}`}
              onClick={() => setItems(items.filter((x) => x.id !== entry.id))}
            >
              <Close size={14} />
            </Button>
          </div>
        ))}
      </div>
      {items.length < 50 && (
        <div className="mt-2 flex items-center gap-1">
          <input
            maxLength={240}
            aria-label="New checklist item"
            placeholder="Add an item, then keep typing"
            className="min-h-8 flex-1 rounded-lg border-white bg-white px-2.5 py-1.5 md:text-[13px]"
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                e.preventDefault()
                add()
              }
            }}
          />
          <Button variant="icon" onClick={add} disabled={!text.trim()} aria-label="Add item">
            <Plus size={16} />
          </Button>
        </div>
      )}
    </fieldset>
  )
}

export function LabelPicker({
  selected,
  add,
  close,
}: {
  selected: Label[]
  add: (label: Label) => void
  close?: () => void
}) {
  const { cards } = useWorkspace()
  const [query, setQuery] = useState('')
  const [color, setColor] = useState<Color>('violet')
  const [active, setActive] = useState(0)
  const names = selected.map((label) => label.name.toLowerCase())
  const search = query.trim().toLowerCase()
  // One list, two kinds of row: labels already used on the board, and the label
  // the typed text would create. Both answer the same Enter.
  const known = new Map<string, Label>()
  for (const card of cards) {
    for (const label of card.labels) {
      if (names.includes(label.name.toLowerCase())) continue
      if (search && !label.name.toLowerCase().includes(search)) continue
      known.set(label.name, label)
    }
  }
  const choices = Array.from(known.values()).slice(0, 6)
  const taken = [...names, ...choices.map((label) => label.name.toLowerCase())]
  const creatable = !!search && !taken.includes(search) && selected.length < 6
  const rows = choices.length + (creatable ? 1 : 0)
  const current = Math.min(active, Math.max(0, rows - 1))
  const create = () => add({ name: query.trim(), color })

  if (selected.length >= 6) return <p>A card can have up to six labels.</p>

  return (
    <div className="rounded-xl border border-line bg-white p-1.5 shadow-xs">
      <input
        data-focus
        role="combobox"
        aria-expanded="true"
        aria-controls="label-options"
        aria-autocomplete="list"
        aria-label="Find or create a label"
        placeholder="Find a label, or type a new one"
        className="min-h-9 border-0 bg-transparent shadow-none focus-visible:ring-0"
        value={query}
        maxLength={32}
        onChange={(event) => {
          setQuery(event.target.value)
          setActive(0)
        }}
        onKeyDown={(event) => {
          if (event.nativeEvent.isComposing) return
          if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
            event.preventDefault()
            const step = event.key === 'ArrowDown' ? 1 : -1
            setActive((current + step + rows) % Math.max(1, rows))
            return
          }
          if (event.key === 'Enter') {
            event.preventDefault()
            const choice = choices[current]
            if (choice) add(choice)
            else if (creatable) create()
            return
          }
          if (event.key === 'Escape' && close) {
            event.preventDefault()
            close()
          }
        }}
      />
      <div id="label-options" role="listbox" aria-label="Labels" className="flex flex-col">
        {choices.map((label, index) => (
          <button
            key={label.name}
            type="button"
            role="option"
            aria-selected={index === current}
            className="flex min-h-9 items-center gap-2 rounded-lg px-2 text-left text-[13px] hover:bg-soft aria-selected:bg-soft"
            onMouseEnter={() => setActive(index)}
            onClick={() => add(label)}
          >
            <Tag label={label} />
          </button>
        ))}
        {creatable && (
          <button
            type="button"
            role="option"
            aria-selected={current === choices.length}
            className="flex min-h-9 items-center gap-2 rounded-lg px-2 text-left text-[13px] hover:bg-soft aria-selected:bg-soft"
            onClick={create}
          >
            <Tag label={{ name: query.trim(), color }} />
            <span className="truncate text-muted">Create</span>
          </button>
        )}
        {!rows && <p className="px-2 py-2 text-[13px] text-muted">No labels yet.</p>}
      </div>
      {creatable && (
        <div className="border-t border-line/70 p-1.5">
          <Swatches value={color} onSelect={setColor} />
        </div>
      )}
    </div>
  )
}
