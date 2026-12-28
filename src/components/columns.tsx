import {
  type Announcements,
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
import { horizontalListSortingStrategy, SortableContext, useSortable } from '@dnd-kit/sortable'
import { MotionConfig, motion, useReducedMotion } from 'motion/react'
import {
  type KeyboardEvent,
  type ReactNode,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react'
import { twMerge } from 'tailwind-merge'
import { errorText } from '../client/api'
import { type BoardTarget, boardStep, focusItem } from '../client/board-navigation'
import { matches, useWorkspace } from '../client/workspace'
import type { Command } from '../domain/commands'
import type { BoardList, Card } from '../domain/model'
import { groupCards, listMove, type Placement, projectLists } from '../domain/placement'
import { photosIn } from '../domain/rich-text'
import { CardComposer } from './card-composer'
import {
  AlignLeft,
  Calendar,
  Check,
  CheckboxChecked,
  Image as ImageIcon,
  ListPlus,
  Message,
  Plus,
} from './icons'
import { ListMenu } from './list-menu'
import { ListMark, Tag } from './primitives'
import { Button } from './ui'

type Move = Extract<Command, { type: 'card.move' | 'list.move' }>
type Navigate = (event: KeyboardEvent<HTMLButtonElement>, list: BoardList, card?: Card) => void

const glide = { duration: 0.21, ease: [0.22, 0.72, 0.18, 1] } as const

const announcements: Announcements = {
  onDragStart: ({ active }) => `Picked up ${active.data.current?.title}.`,
  onDragOver: ({ over }) => over?.data.current?.destination,
  onDragEnd: ({ active, over }) =>
    over ? `Dropped ${active.data.current?.title}.` : 'Move canceled.',
  onDragCancel: () => 'Move canceled.',
}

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
const locateSlot: CollisionDetection = ({
  pointerCoordinates,
  droppableContainers,
  droppableRects,
  active,
}) => {
  if (!pointerCoordinates) return []
  const { x, y } = pointerCoordinates
  if (active.data.current?.kind === 'list') {
    // DnD Kit measures the untransformed columns. The closest slot stays
    // stable while other columns slide aside, even over a card or a gap.
    let nearest: { id: string | number; distance: number } | undefined
    for (const container of droppableContainers) {
      if (container.data.current?.kind !== 'list') continue
      const rect = droppableRects.get(container.id)
      if (!rect || y < rect.top - 12 || y > rect.bottom) continue
      const distance = Math.abs(x - (rect.left + rect.width / 2))
      if (!nearest || distance < nearest.distance) nearest = { id: container.id, distance }
    }
    return nearest && x >= 0 && x <= window.innerWidth ? [nearest] : []
  }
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
  const [pending, setPending] = useState<Move>()
  const [focus, setFocus] = useState<BoardTarget>()
  // A keyboard move has no pointer to follow, so the card that lands keeps a
  // short accent ring and its new list brightens for a moment.
  const [landed, setLanded] = useState<string>()
  useEffect(() => {
    if (!landed) return
    const timer = setTimeout(() => setLanded(undefined), 900)
    return () => clearTimeout(timer)
  }, [landed])
  const [announcement, announce] = useState('')
  const reduceMotion = useReducedMotion()
  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 250, tolerance: 7 } }),
  )
  const active = cards.find((card) => card.id === dragging)
  const order = projectLists(lists, pending?.type === 'list.move' ? pending : undefined)
  const groups = groupCards(
    lists,
    cards,
    preview ?? (pending?.type === 'card.move' ? pending : undefined),
  )
  for (const [id, items] of groups)
    groups.set(
      id,
      items.filter((card) => matches(card, filter)),
    )

  // Moving between columns remounts a card. Restore focus for local actions
  // and keep the moved heading visible after edge scrolling on touch screens.
  useLayoutEffect(() => {
    if (focus) {
      focusItem(focus)
      setFocus(undefined)
    }
  }, [focus])

  function placement({ active, over }: DragOverEvent): Placement | undefined {
    const target = over?.data.current
    if (!target || target.kind === 'list' || active.data.current?.kind === 'list') return
    return { id: String(active.id), listId: target.listId, beforeId: target.beforeId }
  }

  function cancelDrag() {
    setDragging(undefined)
    setPreview(undefined)
  }

  async function move(command?: Move, reveal = false) {
    if (!command || pending) return
    if (command.type === 'card.move') {
      const siblings = cards.filter((card) => card.listId === command.listId)
      const index = siblings.findIndex((card) => card.id === command.id)
      if (index >= 0 && (siblings[index + 1]?.id ?? null) === command.beforeId) return
    }
    const target: BoardTarget = {
      type: command.type === 'list.move' ? 'list' : 'card',
      id: command.id,
    }
    if (reveal) setFocus(target)
    if (reveal && command.type === 'card.move') setLanded(command.id)
    setPending(command)
    try {
      const { change } = await submit(command)
      if (reveal && change.kind === 'list.put') {
        const index = projectLists(lists, command).findIndex((list) => list.id === command.id)
        announce(`${change.list.title} moved to column ${index + 1} of ${lists.length}.`)
      }
      if (reveal && change.kind === 'card.put') {
        const destination = lists.find((list) => list.id === change.card.listId)
        if (destination) announce(`${change.card.title} moved in ${destination.title}.`)
      }
    } catch (error) {
      notify(errorText(error))
      if (reveal) setFocus(target)
      if (reveal && command.type === 'card.move') setLanded(command.id)
    } finally {
      setPending(undefined)
    }
  }

  function drop(event: DragEndEvent) {
    cancelDrag()
    const { active, over } = event
    if (active.data.current?.kind === 'list') {
      if (over?.data.current?.kind !== 'list') return
      void move(
        listMove(
          lists,
          String(active.id),
          lists.findIndex((list) => list.id === over.id),
        ),
        true,
      )
    } else {
      const destination = placement(event)
      if (destination) void move({ type: 'card.move', ...destination })
    }
  }

  const navigate: Navigate = (event, list, card) => {
    // Alt and a side arrow hops between lists at heading level, so reaching the
    // far column does not mean walking every card in between.
    if (event.altKey && (event.key === 'ArrowLeft' || event.key === 'ArrowRight')) {
      event.preventDefault()
      const index = lists.findIndex((entry) => entry.id === list.id)
      const next = lists[index + (event.key === 'ArrowLeft' ? -1 : 1)]
      if (next) focusItem({ type: 'list', id: next.id }, 'smooth')
      return
    }
    if (dragging || event.altKey || event.ctrlKey || event.metaKey || event.nativeEvent.isComposing)
      return
    if (card && event.key === 'm') {
      event.preventDefault()
      show({ kind: 'move', id: card.id })
      return
    }
    if (!event.key.startsWith('Arrow') && event.key !== 'Home' && event.key !== 'End') return
    event.preventDefault()
    const step = boardStep(order, groups, list, card, event.key, event.shiftKey)
    if (!step) return
    if (step.type === 'list.move' || step.type === 'card.move') void move(step, true)
    else focusItem(step)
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
        accessibility={{
          announcements,
          screenReaderInstructions: {
            draggable: 'Use arrow keys to navigate. Hold Shift with arrows to move a list or card.',
          },
        }}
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
          className="flex min-h-0 w-full flex-1 snap-x snap-proximity scroll-px-3.5 items-start gap-(--list-gap) overflow-x-auto overflow-y-hidden overscroll-x-contain px-3.5 pt-1.5 [--list-gap:0.875rem] [scrollbar-width:thin] [scrollbar-color:#6f706e35_transparent] data-[dragging=true]:snap-none md:scroll-pl-20 md:[--list-gap:1rem] md:pr-5 md:pl-20"
          data-dragging={!!dragging}
        >
          <SortableContext
            items={order.map((list) => list.id)}
            strategy={horizontalListSortingStrategy}
          >
            {order.map((list) => (
              <Column
                key={list.id}
                list={list}
                items={groups.get(list.id) ?? []}
                disabled={!!pending}
                landed={landed}
                move={(index) => void move(listMove(lists, list.id, index), true)}
                navigate={navigate}
              />
            ))}
          </SortableContext>
          <button
            type="button"
            className="flex h-8.5 w-32 shrink-0 snap-end items-center justify-center gap-1.5 rounded-lg border border-dashed border-stone-300 bg-white/40 text-[13px] font-medium text-muted hover:bg-ink/5 hover:text-ink"
            onClick={() => show({ kind: 'list' })}
          >
            <Plus size={17} /> Add a list
          </button>
        </motion.main>
        {/* Sortable moves the real column under the pointer when no overlay is mounted. */}
        {(!dragging || active) && (
          <DragOverlay
            className="pointer-events-none"
            dropAnimation={reduceMotion ? null : landCard}
          >
            {active && (
              <div aria-hidden="true" className="card-surface lifted-card">
                <CardContents card={active} />
                <span className="absolute right-1.5 bottom-1 size-9">
                  <CompletionMark done={active.completed} />
                </span>
              </div>
            )}
          </DragOverlay>
        )}
      </DndContext>
      <div className="sr-only" role="status">
        {announcement}
      </div>
    </MotionConfig>
  )
}

function Column({
  list,
  items,
  disabled,
  landed,
  move,
  navigate,
}: {
  list: BoardList
  items: Card[]
  disabled: boolean
  landed?: string
  move: (index: number) => void
  navigate: Navigate
}) {
  const { lists, show } = useWorkspace()
  const [composing, setComposing] = useState(false)
  const reduceMotion = useReducedMotion()
  // Cards already on the board must not fly in on first paint; anything that
  // mounts afterwards (a local add or a collaborator's card) rises instead.
  const settled = useRef(false)
  const enterCards = settled.current
  useEffect(() => {
    settled.current = true
  }, [])
  const sortable = lists.length > 1
  const {
    listeners,
    setActivatorNodeRef,
    setNodeRef,
    transform,
    transition,
    isDragging,
    index,
    attributes,
  } = useSortable({
    id: list.id,
    data: { kind: 'list', title: list.title, destination: `Column ${list.title}` },
    disabled: disabled || !sortable,
    transition: reduceMotion ? null : { duration: 200, easing: `cubic-bezier(${glide.ease})` },
  })

  // Moving the real column beyond the last slot would grow scrollWidth
  // on every frame of edge scrolling. Bound it to the existing columns.
  const step = '(100% + var(--list-gap))'
  const offset =
    isDragging && transform
      ? `clamp(${-index} * ${step}, ${transform.x}px, ${lists.length - index - 1} * ${step})`
      : `${transform?.x}px`

  function add() {
    if (composing) {
      document.querySelector<HTMLElement>(`[data-list-id="${list.id}"] textarea`)?.focus()
    }
    setComposing(true)
  }

  return (
    <section
      ref={setNodeRef}
      data-list-id={list.id}
      aria-label={list.title}
      data-lifted={isDragging}
      className="relative flex h-full w-[82vw] min-w-0 flex-none snap-start flex-col sm:w-auto sm:max-w-75 sm:flex-[1_0_15rem] data-[lifted=true]:z-10 data-[lifted=true]:cursor-grabbing data-[lifted=true]:rounded-2xl data-[lifted=true]:shadow-[0_28px_60px_-26px_rgba(37,37,35,0.55)] data-[lifted=true]:ring-1 data-[lifted=true]:ring-ink/10"
      style={{
        transform: transform
          ? `translate3d(${offset},0,0)${isDragging ? ' scale(1.02)' : ''}`
          : undefined,
        transition,
        willChange: transform ? 'transform' : undefined,
      }}
    >
      <header className="mb-2 flex h-8 shrink-0 items-center [&>button]:size-7 pointer-coarse:[&>button]:size-9">
        <h2 className="min-w-0 flex-1">
          <button
            type="button"
            ref={setActivatorNodeRef}
            {...listeners}
            data-list-handle
            aria-describedby={attributes['aria-describedby']}
            aria-keyshortcuts="Shift+ArrowLeft Shift+ArrowRight Alt+ArrowLeft Alt+ArrowRight N"
            aria-label={list.title}
            title={
              sortable
                ? `${list.title} · Drag or Shift + arrows to reorder, click to edit`
                : 'Edit list'
            }
            className={twMerge(
              'flex h-8 w-full items-center gap-2 rounded-lg px-1 text-left text-[15px] font-bold tracking-tight select-none hover:bg-ink/5 [-webkit-touch-callout:none]',
              sortable && 'cursor-grab active:cursor-grabbing',
            )}
            onClick={() => show({ kind: 'list', id: list.id })}
            onKeyDown={(event) => navigate(event, list)}
          >
            <ListMark
              color={list.color}
              icon={list.icon}
              stage={{ index: lists.indexOf(list), count: lists.length }}
            />
            <span className="truncate">{list.title}</span>
            <span className="min-w-4.5 shrink-0 rounded-md bg-[#e6e6e1] px-1 text-center text-[11px]/4.5 font-semibold text-muted">
              {items.length}
            </span>
          </button>
        </h2>
        <Button
          variant="icon"
          data-new-card
          title="Add card (N)"
          aria-label={`Add card to ${list.title}`}
          onClick={add}
        >
          <Plus size={16} />
        </Button>
        <ListMenu list={list} add={add} move={move} disabled={disabled} />
      </header>
      <CardStack list={list}>
        {items.map((card) => (
          <CardTile
            key={card.id}
            card={card}
            list={list}
            disabled={disabled}
            enter={enterCards}
            landed={landed === card.id}
            navigate={navigate}
          />
        ))}
        {composing ? (
          <CardComposer listId={list.id} close={() => setComposing(false)} />
        ) : (
          <motion.div layout="position" className="relative min-h-12 flex-1">
            <button
              type="button"
              className="flex h-8 w-full items-center justify-center gap-1.5 rounded-lg text-[13px] font-medium text-muted hover:bg-ink/5 hover:text-ink"
              onClick={add}
            >
              <Plus size={15} /> Add a card
            </button>
          </motion.div>
        )}
      </CardStack>
    </section>
  )
}

function CardStack({ list, children }: { list: BoardList; children: ReactNode }) {
  const { setNodeRef } = useDroppable({
    id: `end-${list.id}`,
    data: { listId: list.id, beforeId: null, stack: true, destination: `End of ${list.title}` },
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

function CardTile({
  card,
  list,
  disabled,
  enter,
  landed,
  navigate,
}: {
  card: Card
  list: BoardList
  disabled: boolean
  enter: boolean
  landed: boolean
  navigate: Navigate
}) {
  const { show, submit, notify } = useWorkspace()
  const { isDragging, setNodeRef, listeners } = useDraggable({
    id: card.id,
    disabled,
    data: { title: card.title },
  })
  const { setNodeRef: dropRef } = useDroppable({
    id: `before-${card.id}`,
    data: {
      listId: list.id,
      beforeId: card.id,
      destination: `Before ${card.title} in ${list.title}`,
    },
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
      // No shared layout id: a card that changes list should land where it
      // belongs instead of stretching across the board. Reordering inside a
      // list still animates because the element stays mounted.
      layout={isDragging ? false : 'position'}
      initial={enter ? { opacity: 0, y: 10 } : false}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.22, ease: glide.ease }}
      ref={dropRef}
      data-card-id={card.id}
      data-landed={landed || undefined}
      className={twMerge(
        'group relative shrink-0 rounded-2xl transition-shadow duration-300',
        enter && 'card-arrive',
        landed && 'ring-2 ring-accent/50 shadow-float',
        isDragging && 'bg-accent/[0.07] ring-1 ring-inset ring-accent/25',
      )}
    >
      <article
        className="card-surface transition-[box-shadow,border-color] hover:border-stone-300 hover:shadow-float data-[dragging=true]:opacity-0"
        data-dragging={isDragging}
        ref={setNodeRef}
      >
        <button
          type="button"
          className="block w-full cursor-grab rounded-[inherit] text-left select-none active:cursor-grabbing [-webkit-touch-callout:none]"
          {...listeners}
          data-open-card
          aria-keyshortcuts="Shift+ArrowUp Shift+ArrowDown Shift+ArrowLeft Shift+ArrowRight Alt+ArrowLeft Alt+ArrowRight M N"
          aria-label={card.title}
          title={`${card.title} · Shift + Arrows move it`}
          onKeyDown={(event) => navigate(event, list, card)}
          onClick={() => show({ kind: 'card', id: card.id })}
        >
          <CardContents card={card} />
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
      strokeWidth={2}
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
            !hasDetails && 'pr-7',
          )}
        >
          {title}
        </span>

        {!!hasDetails && (
          <span className="mt-0.5 flex w-full min-h-5 flex-wrap items-center gap-x-3.5 gap-y-1 pr-6 text-xs font-medium text-muted tabular-nums [&>span]:flex [&>span]:items-center [&>span]:gap-1.5 [&>[data-done=true]]:text-success">
            {dueDate && (
              <span className="tabular-nums" data-done={completed}>
                <Calendar size={14} />
                <time dateTime={dueDate}>{dateFormat.format(new Date(dueDate))}</time>
              </span>
            )}
            {!!checklist.length && (
              <span data-done={checked === checklist.length}>
                <CheckboxChecked size={14} />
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
                <Message size={13} />
                {card.commentCount}
              </span>
            )}
          </span>
        )}
      </span>
    </>
  )
}
