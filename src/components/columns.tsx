import {
  type CollisionDetection,
  DndContext,
  type DragEndEvent,
  type DragOverEvent,
  DragOverlay,
  type DropAnimation,
  MouseSensor,
  TouchSensor,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
} from '@dnd-kit/core'
import {
  AlignLeft,
  ArrowRightLeft,
  CalendarDays,
  Check,
  Ellipsis,
  Image as ImageIcon,
  ListPlus,
  MessageSquare,
  Plus,
  SquareCheckBig,
  X,
} from 'lucide-react'
import { MotionConfig, motion, useReducedMotion } from 'motion/react'
import { type ReactNode, useEffect, useRef, useState } from 'react'
import { twMerge } from 'tailwind-merge'
import { errorText } from '../client/api'
import { matches, noFilter, useWorkspace } from '../client/workspace'
import type { BoardList, Card } from '../domain/model'
import { groupCards, type Placement } from '../domain/placement'
import { photosIn } from '../domain/rich-text'
import { ListIconGlyph } from './list-icons'
import { ListMark, Tag, useOperation } from './primitives'
import { Button } from './ui'

type Target = { listId: string; beforeId: string | null }

const glide = { duration: 0.21, ease: [0.22, 0.72, 0.18, 1] } as const

// The overlay's child is lifted and tilted. Measure its untransformed wrapper
// so the last frame lines up with the real card, including its width and shadow.
const landCard: DropAnimation = async ({ active, dragOverlay }) => {
  const tile = dragOverlay.node.firstElementChild
  if (!(tile instanceof HTMLElement)) return
  const from = dragOverlay.node.getBoundingClientRect()
  const to = active.rect
  if (!from.width || !from.height) return
  const x = to.left - from.left + (to.width - from.width) / 2
  const y = to.top - from.top + (to.height - from.height) / 2
  const duration = Math.min(310, 190 + Math.hypot(x, y) * 0.22)
  const lifted = getComputedStyle(tile)
  const animation = tile.animate(
    [
      { transform: lifted.transform, boxShadow: lifted.boxShadow },
      {
        transform: `translate(${x}px, ${y}px) scale(${to.width / from.width}, ${to.height / from.height})`,
        boxShadow: getComputedStyle(active.node).boxShadow,
      },
    ],
    { duration, easing: `cubic-bezier(${glide.ease})`, fill: 'forwards' },
  )
  active.node.style.visibility = 'hidden'
  try {
    await animation.finished
  } catch {
    // Removing a card or leaving the board can cancel a drop in flight.
  } finally {
    active.node.style.visibility = ''
    tile.style.visibility = 'hidden'
  }
}

// Measure logical slots, not animated card rectangles. The dragged card is
// skipped so its own placeholder can't change the target under the pointer.
const locateSlot: CollisionDetection = ({ pointerCoordinates, droppableContainers, active }) => {
  if (!pointerCoordinates) return []
  const { x, y } = pointerCoordinates
  for (const container of droppableContainers) {
    if (!container.data.current?.stack) continue
    const stack = container.node.current
    if (!stack) continue
    const rect = stack.getBoundingClientRect()
    if (x < rect.left || x > rect.right || y < rect.top || y > rect.bottom) continue
    const pointer = y - rect.top + stack.scrollTop
    for (const slot of stack.querySelectorAll<HTMLElement>('[data-card-id]')) {
      const id = slot.dataset.cardId
      if (id && id !== active.id && pointer < slot.offsetTop + slot.offsetHeight / 2) {
        return [{ id: `before-${id}` }]
      }
    }
    return [{ id: container.id }]
  }
  return []
}

export function Columns() {
  const { lists, cards, board, filter, show, submit, notify } = useWorkspace()
  const [dragging, setDragging] = useState<string>()
  const [preview, setPreview] = useState<Placement>()
  const [pending, setPending] = useState<Placement>()
  const reduceMotion = useReducedMotion()
  const [composer, setComposer] = useState<string>()
  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 250, tolerance: 7 } }),
  )
  const active = cards.find((card) => card.id === dragging)
  const groups = groupCards(lists, cards, preview ?? pending)

  function placement({ active, over }: DragOverEvent): Placement | undefined {
    const target = over?.data.current as Target | undefined
    if (!target) return
    return { id: String(active.id), listId: target.listId, beforeId: target.beforeId }
  }

  function cancelDrag() {
    setDragging(undefined)
    setPreview(undefined)
  }

  async function drop(event: DragEndEvent) {
    const move = placement(event)
    cancelDrag()
    if (!move) return
    const siblings = cards.filter((card) => card.listId === move.listId)
    const index = siblings.findIndex((card) => card.id === move.id)
    if (index >= 0 && (siblings[index + 1]?.id ?? null) === move.beforeId) return
    setPending(move)
    try {
      await submit({ type: 'card.move', ...move })
    } catch (error) {
      notify(errorText(error))
    } finally {
      setPending(undefined)
    }
  }

  if (!lists.length)
    return (
      <main className="flex flex-1 flex-col items-center justify-center gap-4 px-6 pb-[10vh] text-center [&>h2]:font-display [&>h2]:text-2xl [&>h2]:font-semibold [&>p]:text-muted">
        <ListPlus size={34} strokeWidth={1.6} />
        <h2>Add your first list</h2>
        <p>Start with a stage like “To do” and add cards to it.</p>
        <Button onClick={() => show({ kind: 'list' })}>
          <Plus size={17} /> Add a list
        </Button>
      </main>
    )

  return (
    <MotionConfig reducedMotion="user" transition={{ layout: glide }}>
      <DndContext
        id="board"
        sensors={sensors}
        collisionDetection={locateSlot}
        autoScroll={{ threshold: { x: 0.04, y: 0.1 } }}
        onDragStart={({ active }) => setDragging(String(active.id))}
        onDragOver={(event) => setPreview(placement(event))}
        onDragCancel={cancelDrag}
        onDragEnd={drop}
      >
        <motion.main
          layoutScroll
          aria-label={board.title}
          className="flex min-h-0 w-full flex-1 snap-x snap-proximity scroll-px-3 items-start gap-3.5 overflow-x-auto overflow-y-hidden overscroll-x-contain px-3.5 [scrollbar-width:thin] [scrollbar-color:#6f706e35_transparent] data-[dragging=true]:snap-none md:scroll-pl-20 md:gap-4 md:pr-5 md:pl-20"
          data-dragging={!!active}
        >
          {lists.map((list) => {
            const items = (groups.get(list.id) ?? []).filter((card) => matches(card, filter))
            return (
              <motion.section
                layout="position"
                key={list.id}
                className="flex h-full w-[82vw] min-w-0 flex-none snap-start flex-col sm:w-auto sm:max-w-75 sm:flex-[1_0_15rem]"
                data-list-id={list.id}
                aria-label={list.title}
              >
                <header className="mb-2 flex h-8 shrink-0 items-center pl-1 [&>button]:size-7">
                  <ListMark color={list.color} />
                  <ListIconGlyph icon={list.icon} className="ml-1.5 shrink-0 text-stone-500" />
                  <h2
                    className="ml-2 truncate text-[15px] font-bold tracking-tight"
                    title={list.title}
                  >
                    {list.title}
                  </h2>
                  <span className="mr-auto ml-2 min-w-4.5 rounded-md bg-[#e6e6e1] px-1 text-center text-[11px]/4.5 font-semibold text-muted">
                    {items.length}
                  </span>
                  <Button
                    variant="icon"
                    aria-label={`Add card to ${list.title}`}
                    onClick={() => setComposer(list.id)}
                  >
                    <Plus size={18} />
                  </Button>
                  <Button
                    variant="icon"
                    aria-label={`Edit list ${list.title}`}
                    onClick={() => show({ kind: 'list', id: list.id })}
                  >
                    <Ellipsis size={19} />
                  </Button>
                </header>
                <CardStack listId={list.id}>
                  {items.map((card) => (
                    <CardTile key={card.id} card={card} list={list} disabled={!!pending} />
                  ))}
                  {composer === list.id ? (
                    <Composer list={list} close={() => setComposer(undefined)} />
                  ) : (
                    <motion.div layout="position" className="relative min-h-12 flex-1">
                      <button
                        type="button"
                        className="flex h-8 w-full items-center justify-center gap-1.5 rounded-lg text-[13px] font-medium text-muted hover:bg-ink/5 hover:text-ink"
                        onClick={() => setComposer(list.id)}
                      >
                        <Plus size={16} /> Add a card
                      </button>
                    </motion.div>
                  )}
                </CardStack>
              </motion.section>
            )
          })}
          <button
            type="button"
            className="flex h-8.5 w-32 shrink-0 snap-end items-center justify-center gap-1.5 rounded-lg border border-dashed border-stone-300 bg-white/40 text-[13px] font-medium text-muted hover:bg-ink/5 hover:text-ink"
            onClick={() => show({ kind: 'list' })}
          >
            <Plus size={17} /> Add a list
          </button>
        </motion.main>
        <DragOverlay className="pointer-events-none" dropAnimation={reduceMotion ? null : landCard}>
          {active && (
            <div aria-hidden="true" className="card-surface lifted-card">
              <CardContents card={active} />
              <span className="absolute right-1.5 bottom-1 size-9">
                <CompletionMark done={active.completed} />
              </span>
            </div>
          )}
        </DragOverlay>
      </DndContext>
    </MotionConfig>
  )
}

function CardStack({ listId, children }: { listId: string; children: ReactNode }) {
  const { setNodeRef } = useDroppable({
    id: `end-${listId}`,
    data: { listId, beforeId: null, stack: true },
  })
  return (
    <motion.div
      layoutScroll
      ref={setNodeRef}
      className="relative -mx-2 -mt-1 flex min-h-0 flex-1 flex-col gap-2.5 overflow-x-hidden overflow-y-auto overscroll-y-contain px-2 pt-1 pb-6 [scrollbar-width:thin] [scrollbar-color:transparent_transparent] hover:[scrollbar-color:#20221e22_transparent]"
    >
      {children}
    </motion.div>
  )
}

function CardTile({ card, list, disabled }: { card: Card; list: BoardList; disabled: boolean }) {
  const { show, submit, notify } = useWorkspace()
  const { isDragging, setNodeRef, listeners } = useDraggable({ id: card.id, disabled })
  const { setNodeRef: dropRef } = useDroppable({
    id: `before-${card.id}`,
    data: { listId: list.id, beforeId: card.id },
  })

  async function toggle() {
    try {
      await submit({
        type: 'card.update',
        id: card.id,
        version: card.version,
        fields: { completed: !card.completed },
      })
    } catch (error) {
      notify(errorText(error))
    }
  }

  return (
    <motion.div
      layout={isDragging ? false : 'position'}
      layoutId={isDragging ? undefined : card.id}
      ref={dropRef}
      data-card-id={card.id}
      className={twMerge(
        'relative shrink-0 rounded-2xl',
        isDragging && 'bg-accent/[0.07] ring-1 ring-inset ring-accent/25',
      )}
    >
      <article
        className="card-surface group transition-[box-shadow,border-color] hover:border-stone-300 hover:shadow-float data-[dragging=true]:opacity-0"
        data-dragging={isDragging}
        ref={setNodeRef}
      >
        <button
          type="button"
          className="block w-full rounded-[inherit] text-left select-none [-webkit-touch-callout:none]"
          {...listeners}
          aria-label={card.title}
          onClick={() => show({ kind: 'card', id: card.id })}
        >
          <CardContents card={card} />
        </button>
        <button
          className={twMerge(
            'absolute top-2 right-2 grid size-7 place-items-center rounded-lg border border-line/60 bg-white text-charcoal opacity-0 shadow-sm transition-opacity group-focus-within:opacity-100 group-hover:opacity-100 hover:bg-soft',
            !card.cover && !card.labels.length && !hasCardDetails(card) && 'right-10',
          )}
          type="button"
          title="Move card"
          aria-label={`Move ${card.title}`}
          onClick={() => show({ kind: 'move', id: card.id })}
        >
          <ArrowRightLeft size={15} />
        </button>
        <button
          type="button"
          className="absolute right-1.5 bottom-1 size-9 rounded-full aria-[pressed=false]:hover:[&_svg]:border-success aria-[pressed=false]:hover:[&_svg]:text-success"
          aria-pressed={card.completed}
          title={card.completed ? 'Mark incomplete' : 'Mark complete'}
          aria-label={`Mark ${card.title} ${card.completed ? 'incomplete' : 'complete'}`}
          onClick={toggle}
        >
          <CompletionMark done={card.completed} />
        </button>
      </article>
    </motion.div>
  )
}

function CompletionMark({ done }: { done: boolean }) {
  return (
    <Check
      strokeWidth={3}
      className={twMerge(
        'absolute right-2.5 bottom-2.5 size-4 rounded-full border-[1.5px] border-stone-300 p-0.5 text-transparent transition-colors',
        done && 'border-transparent bg-[#379773] text-white',
      )}
    />
  )
}

const dateFormat = new Intl.DateTimeFormat('en-US', {
  month: 'short',
  day: 'numeric',
  timeZone: 'UTC',
})

function hasCardDetails(card: Card) {
  return !!(
    card.dueDate ||
    card.checklist.length ||
    card.description.trim() ||
    card.commentCount ||
    photosIn(card.descriptionDoc).length
  )
}

function CardContents({ card }: { card: Card }) {
  const { labels, description, title, cover, dueDate, checklist, completed } = card
  const checked = checklist.filter((item) => item.done).length
  const photos = photosIn(card.descriptionDoc).length
  const hasDetails = hasCardDetails(card)
  return (
    <>
      {cover && (
        <img
          className="pointer-events-none mx-1.5 mt-1.5 aspect-[2.55] w-[calc(100%-0.75rem)] rounded-[11px] object-cover"
          draggable={false}
          src={`/covers/${cover}.svg`}
          alt=""
        />
      )}
      <span className="flex flex-col items-start gap-2 px-3.5 py-3">
        {labels.length > 0 && (
          <span className="flex flex-wrap items-center gap-1.5 pr-5">
            {labels.map((label) => (
              <Tag label={label} key={label.name} />
            ))}
          </span>
        )}
        <span
          className={twMerge(
            'max-w-full text-[15px]/5.5 font-semibold tracking-[-0.02em] wrap-anywhere',
            (!hasDetails || (!cover && !labels.length)) && 'pr-7',
            !hasDetails && !cover && !labels.length && 'pr-14',
          )}
        >
          {title}
        </span>

        {!!hasDetails && (
          <span className="mt-0.5 flex w-full min-h-5 flex-wrap items-center gap-x-3.5 gap-y-1 pr-6 text-xs font-medium text-muted tabular-nums [&>span]:flex [&>span]:items-center [&>span]:gap-1.5 [&>[data-done=true]]:text-success">
            {dueDate && (
              <span className="tabular-nums" data-done={completed}>
                <CalendarDays size={14} />
                <time dateTime={dueDate}>{dateFormat.format(new Date(dueDate))}</time>
              </span>
            )}
            {!!checklist.length && (
              <span data-done={checked === checklist.length}>
                <SquareCheckBig size={14} />
                {checked}/{checklist.length}
              </span>
            )}
            {description.trim() && (
              <span title="Has a description">
                <AlignLeft size={15} />
              </span>
            )}
            {photos > 0 && (
              <span title="Photos">
                <ImageIcon size={14} />
                {photos}
              </span>
            )}
            {card.commentCount > 0 && (
              <span title="Comments">
                <MessageSquare size={13} />
                {card.commentCount}
              </span>
            )}
          </span>
        )}
      </span>
    </>
  )
}

function Composer({ list, close }: { list: BoardList; close: () => void }) {
  const { submit, setFilter } = useWorkspace()
  const { run, busy, error } = useOperation()
  const input = useRef<HTMLTextAreaElement>(null)
  const [title, setTitle] = useState('')
  useEffect(() => {
    input.current?.focus()
    input.current?.form?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }, [])
  return (
    <form
      className="flex shrink-0 flex-col gap-2.5 rounded-2xl border border-accent/40 bg-white p-3 shadow-md [&_textarea]:border-0 [&_textarea]:p-1 [&_textarea]:shadow-none [&_textarea]:ring-0"
      onSubmit={(event) => {
        event.preventDefault()
        if (!title.trim()) return
        void run(async () => {
          await submit({ type: 'card.create', listId: list.id, title })
          setFilter(noFilter)
          close()
        })
      }}
    >
      <textarea
        ref={input}
        rows={2}
        placeholder="Card title"
        aria-label="Card title"
        required
        maxLength={240}
        value={title}
        onChange={(e) => setTitle(e.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Escape') close()
          if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
            event.preventDefault()
            event.currentTarget.form?.requestSubmit()
          }
        }}
      />
      {error}
      <div className="flex items-center gap-2">
        <Button type="submit" disabled={busy}>
          Add card
        </Button>
        <Button variant="icon" onClick={close} aria-label="Cancel">
          <X size={18} />
        </Button>
      </div>
    </form>
  )
}
