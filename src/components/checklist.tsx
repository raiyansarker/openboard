import {
  closestCenter,
  DndContext,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
} from '@dnd-kit/core'
import {
  arrayMove,
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable'
import { matchesKeyboardEvent } from '@tanstack/react-hotkeys'
import { Progress, ProgressIndicator, ProgressTrack } from '@ui-sdk/react/progress'
import { useReducedMotion } from 'motion/react'
import { useEffect, useRef } from 'react'
import { twMerge } from 'tailwind-merge'
import type { CheckItem } from '../domain/model'
import { CheckboxChecked, Close, Grip, Plus } from './icons'
import { Button } from './ui'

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
  const complete = done === items.length
  const input = useRef<HTMLInputElement>(null)
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  )

  useEffect(() => {
    if (items.length === 0) input.current?.focus()
    if (input.current === document.activeElement) {
      input.current?.scrollIntoView({ block: 'nearest' })
    }
  }, [items.length])

  function move(from: number, to: number) {
    if (items[from] && items[to] && from !== to) setItems(arrayMove(items, from, to))
  }

  function append() {
    if (!text.trim()) return
    add()
    input.current?.focus()
  }

  return (
    <fieldset className="min-w-0">
      <legend className="sr-only">Checklist</legend>
      <div className="mb-3 flex items-center justify-between font-semibold">
        <span className="flex items-center gap-2">
          <CheckboxChecked size={16} className="text-muted" />
          Checklist
        </span>
        {items.length > 0 && (
          <span
            className={twMerge(
              'text-xs font-semibold text-muted tabular-nums',
              complete && 'text-success',
            )}
          >
            {done}/{items.length}
          </span>
        )}
      </div>
      {items.length > 0 && (
        <Progress value={done} max={items.length} aria-label="Checklist progress" className="mb-2">
          <ProgressTrack className="h-1.5 overflow-hidden rounded-full bg-stone-200">
            <ProgressIndicator
              className={twMerge(
                'h-full rounded-full bg-accent transition-[width]',
                complete && 'bg-success',
              )}
            />
          </ProgressTrack>
        </Progress>
      )}
      <DndContext
        sensors={sensors}
        collisionDetection={closestCenter}
        onDragEnd={({ active, over }) => {
          if (over)
            move(
              items.findIndex((x) => x.id === active.id),
              items.findIndex((x) => x.id === over.id),
            )
        }}
      >
        <SortableContext items={items} strategy={verticalListSortingStrategy}>
          {items.map((item, index) => (
            <ChecklistRow
              key={item.id}
              item={item}
              index={index}
              sortable={items.length > 1}
              move={move}
              update={(patch) =>
                setItems(items.map((x) => (x.id === item.id ? { ...x, ...patch } : x)))
              }
              remove={() => setItems(items.filter((x) => x.id !== item.id))}
            />
          ))}
        </SortableContext>
      </DndContext>
      {items.length < 50 && (
        <div className="mt-2 flex items-center gap-1 rounded-xl border border-line bg-white px-1.5 focus-within:border-accent/60 focus-within:ring-3 focus-within:ring-accent/10">
          <input
            ref={input}
            maxLength={240}
            aria-label="New checklist item"
            placeholder="Add an item…"
            className="min-h-9 flex-1 scroll-mb-6 border-0 bg-transparent px-2 py-1.5 focus:ring-0"
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (!e.defaultPrevented && matchesKeyboardEvent(e.nativeEvent, 'Enter')) {
                e.preventDefault()
                if (!e.repeat) append()
              }
            }}
          />
          <Button variant="icon" onClick={append} disabled={!text.trim()} aria-label="Add item">
            <Plus size={16} />
          </Button>
        </div>
      )}
    </fieldset>
  )
}

function ChecklistRow({
  item,
  index,
  sortable,
  move,
  update,
  remove,
}: {
  item: CheckItem
  index: number
  sortable: boolean
  move: (from: number, to: number) => void
  update: (patch: Partial<CheckItem>) => void
  remove: () => void
}) {
  const reduced = useReducedMotion()
  const {
    attributes,
    listeners,
    setNodeRef,
    setActivatorNodeRef,
    isDragging,
    transform,
    transition,
  } = useSortable({
    id: item.id,
    disabled: !sortable,
    transition: reduced ? null : undefined,
  })
  return (
    <div
      ref={setNodeRef}
      data-reordering={isDragging || undefined}
      className={twMerge(
        'group relative flex items-center gap-2 rounded-lg py-1 pr-1 hover:bg-soft focus-within:bg-soft',
        isDragging && 'z-10 bg-white shadow-float ring-1 ring-line',
      )}
      style={{ transform: transform ? `translateY(${transform.y}px)` : undefined, transition }}
    >
      {sortable && (
        <Button
          variant="icon"
          ref={setActivatorNodeRef}
          {...attributes}
          {...listeners}
          className="w-6 cursor-grab touch-none text-stone-400 active:cursor-grabbing"
          aria-label={`Reorder ${item.text}`}
          title="Drag to reorder, or press Alt + ↑ or ↓ while editing"
        >
          <Grip />
        </Button>
      )}
      <input
        type="checkbox"
        aria-label={item.done ? `Reopen ${item.text}` : `Complete ${item.text}`}
        checked={item.done}
        onChange={() => update({ done: !item.done })}
        className="peer"
      />
      <textarea
        rows={1}
        required
        value={item.text}
        maxLength={240}
        aria-label={`Checklist item ${index + 1}`}
        aria-keyshortcuts="Alt+ArrowUp Alt+ArrowDown"
        className="field-sizing-content min-h-8 flex-1 resize-none rounded-md border-transparent bg-transparent px-1.5 py-1 peer-checked:text-muted peer-checked:line-through focus:bg-white"
        onChange={(e) => update({ text: e.target.value })}
        onKeyDown={(event) => {
          if (event.defaultPrevented) return
          const up = matchesKeyboardEvent(event.nativeEvent, 'Alt+ArrowUp')
          if (!up && !matchesKeyboardEvent(event.nativeEvent, 'Alt+ArrowDown')) return
          event.preventDefault()
          if (!event.repeat) move(index, index + (up ? -1 : 1))
        }}
      />
      <Button
        variant="danger"
        className="size-7 pointer-fine:opacity-0 pointer-fine:group-hover:opacity-100 pointer-fine:group-focus-within:opacity-100"
        aria-label={`Remove ${item.text}`}
        onClick={remove}
      >
        <Close size={14} />
      </Button>
    </div>
  )
}
