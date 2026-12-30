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
  error,
  count,
  editing,
  edit,
  cancel,
  add,
}: {
  items: CheckItem[]
  setItems: (items: CheckItem[]) => void
  text: string
  setText: (text: string) => void
  error: string
  count: number
  editing: boolean
  edit: (open: boolean) => void
  cancel: () => void
  add: () => void
}) {
  const done = items.filter((item) => item.done).length
  const complete = done === items.length
  const input = useRef<HTMLTextAreaElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  const composer = useRef<HTMLDivElement>(null)
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  )

  useEffect(() => {
    if (!editing) return
    const container = composer.current
    if (!container) return
    input.current?.focus({ preventScroll: true })
    // Pasting several lines can push the action row out of a short sheet.
    const reveal = () => {
      if (input.current === document.activeElement) container.scrollIntoView({ block: 'nearest' })
    }
    const observer = new ResizeObserver(reveal)
    observer.observe(container)
    window.addEventListener('resize', reveal)
    return () => {
      observer.disconnect()
      window.removeEventListener('resize', reveal)
    }
  }, [editing])

  function move(from: number, to: number) {
    if (items[from] && items[to] && from !== to) setItems(arrayMove(items, from, to))
  }

  function append() {
    if (!count || error) return
    add()
    input.current?.focus()
    requestAnimationFrame(() => composer.current?.scrollIntoView({ block: 'nearest' }))
  }

  return (
    <fieldset className="min-w-0">
      <legend className="sr-only">Checklist</legend>
      <div className="mb-2 flex items-center gap-2 text-sm font-semibold">
        <CheckboxChecked size={16} className="text-muted" />
        Checklist
        {items.length > 0 && (
          <>
            <Progress
              value={done}
              max={items.length}
              aria-label="Checklist progress"
              className="ml-auto w-24"
            >
              <ProgressTrack className="h-1.5 overflow-hidden rounded-full bg-stone-200">
                <ProgressIndicator
                  className={twMerge(
                    'h-full rounded-full bg-accent transition-[width]',
                    complete && 'bg-success',
                  )}
                />
              </ProgressTrack>
            </Progress>
            <span
              className={twMerge(
                'text-xs font-semibold text-muted tabular-nums',
                complete && 'text-success',
              )}
            >
              {done}/{items.length}
            </span>
          </>
        )}
      </div>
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
      {items.length < 50 &&
        (editing ? (
          <div ref={composer} className="mt-2 scroll-mb-5 space-y-2">
            <textarea
              ref={input}
              rows={1}
              aria-label="New checklist item"
              placeholder="Type an item or paste a list…"
              className="field-sizing-content max-h-36 min-h-10 resize-none rounded-xl px-3 py-2 text-sm"
              value={text}
              aria-invalid={!!error}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => {
                if (e.defaultPrevented || e.nativeEvent.isComposing) return
                if (matchesKeyboardEvent(e.nativeEvent, 'Enter')) {
                  e.preventDefault()
                  if (!e.repeat) append()
                } else if (matchesKeyboardEvent(e.nativeEvent, 'Escape')) {
                  e.preventDefault()
                  e.stopPropagation()
                  cancel()
                  requestAnimationFrame(() => trigger.current?.focus())
                }
              }}
            />
            {error && (
              <p role="alert" className="text-xs text-danger">
                {error}
              </p>
            )}
            <div className="flex items-center gap-2">
              <Button onClick={append} disabled={!count || !!error}>
                <Plus size={14} /> {count > 1 ? `Add ${count} items` : 'Add item'}
              </Button>
              <Button variant="text" className="min-h-9 px-3 text-muted" onClick={cancel}>
                {text.trim() || !items.length ? 'Discard' : 'Done'}
              </Button>
              <span className="ml-auto hidden text-xs text-muted sm:inline">One item per line</span>
            </div>
          </div>
        ) : (
          <Button
            ref={trigger}
            variant="text"
            className="mt-1 min-h-9 rounded-lg px-2.5 text-muted enabled:hover:bg-soft enabled:hover:no-underline"
            onClick={() => edit(true)}
          >
            <Plus size={15} /> Add item
          </Button>
        ))}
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
        'group relative flex items-center rounded-[10px] py-0.5 pr-1.5 hover:bg-soft focus-within:bg-soft',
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
          className="order-last ml-1 cursor-grab touch-none text-stone-400 pointer-fine:opacity-0 pointer-fine:group-hover:opacity-100 pointer-fine:group-focus-within:opacity-100 active:cursor-grabbing"
          aria-label={`Reorder ${item.text}`}
          title="Drag to reorder, or press Alt + ↑ or ↓ while editing"
        >
          <Grip />
        </Button>
      )}
      <label className="grid size-9 shrink-0 cursor-pointer place-items-center">
        <input
          type="checkbox"
          aria-label={item.done ? `Reopen ${item.text}` : `Complete ${item.text}`}
          checked={item.done}
          onChange={() => update({ done: !item.done })}
        />
      </label>
      <textarea
        rows={1}
        required
        value={item.text}
        maxLength={240}
        aria-label={`Checklist item ${index + 1}`}
        aria-keyshortcuts="Alt+ArrowUp Alt+ArrowDown"
        className={twMerge(
          'field-sizing-content min-h-8 flex-1 resize-none rounded-md border-transparent bg-transparent px-1 py-1 focus:bg-white',
          item.done && 'text-muted line-through',
        )}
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
        className="ml-1 pointer-fine:opacity-0 pointer-fine:group-hover:opacity-100 pointer-fine:group-focus-within:opacity-100"
        aria-label={`Remove ${item.text}`}
        onClick={remove}
      >
        <Close size={14} />
      </Button>
    </div>
  )
}
