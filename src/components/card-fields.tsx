import { useState } from 'react'
import { useWorkspace } from '../client/workspace'
import { type CheckItem, type Color, type Cover, covers, type Label } from '../domain/model'
import { Close, Plus } from './icons'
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
  return (
    <fieldset className="min-w-0">
      <legend className="flex w-full items-center justify-between">
        Checklist{' '}
        <span className="text-xs font-medium text-muted">
          {done}/{items.length}
        </span>
      </legend>
      <div className="mb-2 h-1 w-full overflow-hidden rounded-full bg-stone-100">
        <div
          className="h-full bg-emerald-600 transition-[width]"
          style={{ width: `${items.length ? (done / items.length) * 100 : 0}%` }}
        />
      </div>
      {items.map((entry, i) => (
        <div key={entry.id} className="group flex items-center gap-2">
          <input
            type="checkbox"
            aria-label={`Complete ${entry.text}`}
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
            aria-label={`Checklist item ${i + 1}`}
            className="min-h-8 rounded-md border-transparent px-1.5 py-1 hover:bg-soft focus:bg-white peer-checked:text-muted peer-checked:line-through md:text-[13px]"
            onChange={(e) =>
              setItems(items.map((x) => (x.id === entry.id ? { ...x, text: e.target.value } : x)))
            }
          />
          <Button
            variant="icon"
            className="size-7 opacity-70 md:opacity-0 md:group-hover:opacity-100 md:group-focus-within:opacity-100"
            aria-label={`Remove ${entry.text}`}
            onClick={() => setItems(items.filter((x) => x.id !== entry.id))}
          >
            <Close size={14} />
          </Button>
        </div>
      ))}
      {items.length < 50 && (
        <div className="mt-1.5 flex items-center gap-1">
          <input
            maxLength={240}
            aria-label="New checklist item"
            placeholder="Add a checklist item"
            className="min-h-8 rounded-lg px-2.5 py-1.5 md:text-[13px]"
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

export function LabelPicker({ selected, add }: { selected: Label[]; add: (label: Label) => void }) {
  const { cards } = useWorkspace()
  const [name, setName] = useState('')
  const [color, setColor] = useState<Color>('violet')
  const names = selected.map((label) => label.name.toLowerCase())
  const choices = new Map<string, Label>()
  for (const card of cards) {
    for (const label of card.labels) {
      if (!names.includes(label.name.toLowerCase())) choices.set(label.name, label)
    }
  }
  const valid = name.trim() && !names.includes(name.trim().toLowerCase())
  if (selected.length >= 6) return <p>A card can have up to six labels.</p>

  return (
    <fieldset className="flex min-w-0 flex-col gap-4 rounded-2xl bg-soft p-4">
      {!!choices.size && (
        <div className="flex flex-wrap items-center gap-1.5">
          {Array.from(choices.values()).map((label) => (
            <button type="button" key={label.name} onClick={() => add(label)}>
              <Tag label={label} />
            </button>
          ))}
        </div>
      )}
      <div className="flex items-center gap-2">
        <input
          placeholder="New label"
          aria-label="New label"
          value={name}
          maxLength={32}
          onChange={(e) => setName(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
              e.preventDefault()
              if (valid) add({ name: name.trim(), color })
            }
          }}
        />
        <Button
          variant="secondary"
          disabled={!valid}
          onClick={() => add({ name: name.trim(), color })}
        >
          Add
        </Button>
      </div>
      <Swatches value={color} onSelect={setColor} />
    </fieldset>
  )
}
