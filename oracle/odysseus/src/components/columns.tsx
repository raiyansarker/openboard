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
import { matchesKeyboardEvent } from '@tanstack/react-hotkeys'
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
import { listStyle } from './board-design'
import { CardComposer } from './card-composer'
import { CardFace } from './card-face'
import { ListPlus, Plus } from './icons'
import { ListMenu } from './list-menu'
import { ListMark } from './primitives'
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
    if (x < rect.left || x > rect.right || y < rect.top) continue
    // The add control and blank space below the scrollport still accept drops.
    if (y > rect.bottom) {
      const column = stack.closest('[data-list-id]')
      if (column && y <= column.getBoundingClientRect().bottom) return [{ id: container.id }]
      continue
    }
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
  const { lists, cards, board, filter, show, submit, notify, today, singleKeys, roster } =
    useWorkspace()
  const [dragging, setDragging] = useState<string>()
  const [preview, setPreview] = useState<Placement>()
  const [pending, setPending] = useState<Move>()
  const [focus, setFocus] = useState<BoardTarget>()
  // A keyboard move has no pointer to follow, so the card that lands keeps a
  // short accent ring and its new list brightens for a moment.
  const [landed, setLanded] = useState<Placement>()
  useEffect(() => {
    if (!landed) return
    const timer = setTimeout(() => setLanded(undefined), 900)
    return () => clearTimeout(timer)
  }, [landed])
  const [announcement, announce] = useState('')
  const reduceMotion = useReducedMotion()
  // Compare committed data, not mounts. Filtering, dragging a preview and
  // reconnecting to the same revision must not announce a new card.
  const previous = useRef(cards)
  useLayoutEffect(() => {
    const before = previous.current
    previous.current = cards
    if (before === cards || reduceMotion) return
    const prior = new Map(before.map((card) => [card.id, card]))
    for (const card of cards) {
      const old = prior.get(card.id)
      if (
        old &&
        old.version === card.version &&
        old.commentsRevision === card.commentsRevision &&
        old.listId === card.listId &&
        old.position === card.position
      )
        continue
      const tile = document.querySelector<HTMLElement>(`[data-card-id="${card.id}"] .card-surface`)
      if (old && old.completed !== card.completed) {
        if (card.completed)
          tile
            ?.querySelector('[aria-pressed="true"] svg')
            ?.animate(
              [
                { transform: 'scale(0.75)' },
                { transform: 'scale(1.25)', offset: 0.55 },
                { transform: 'scale(1)' },
              ],
              { duration: 250, easing: 'ease-out' },
            )
        continue
      }
      tile?.animate(
        [{ borderColor: 'var(--color-accent)', backgroundColor: '#f3efff' }, { offset: 1 }],
        { duration: 1050, easing: 'ease-out' },
      )
    }
  }, [cards, reduceMotion])
  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 250, tolerance: 7 } }),
  )
  const active = cards.find((card) => card.id === dragging)
  const destination = lists.find((list) => list.id === (preview?.listId ?? active?.listId))
  const order = projectLists(lists, pending?.type === 'list.move' ? pending : undefined)
  const groups = groupCards(
    lists,
    cards,
    preview ?? (pending?.type === 'card.move' ? pending : undefined),
  )
  const unfiltered = new Map(groups)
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
    if (reveal && command.type === 'card.move') setLanded(command)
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
      if (reveal) setLanded(undefined)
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
    const { nativeEvent } = event
    if (
      dragging ||
      event.defaultPrevented ||
      nativeEvent.isComposing ||
      nativeEvent.keyCode === 229
    )
      return
    // Alt and a side arrow hops between lists at heading level, so reaching the
    // far column does not mean walking every card in between.
    if (
      matchesKeyboardEvent(nativeEvent, 'Alt+ArrowLeft') ||
      matchesKeyboardEvent(nativeEvent, 'Alt+ArrowRight')
    ) {
      event.preventDefault()
      const index = lists.findIndex((entry) => entry.id === list.id)
      const next = lists[index + (event.key === 'ArrowLeft' ? -1 : 1)]
      if (next) focusItem({ type: 'list', id: next.id }, reduceMotion ? 'instant' : 'smooth')
      return
    }
    if (card && singleKeys && matchesKeyboardEvent(nativeEvent, 'C')) {
      event.preventDefault()
      if (!event.repeat) show({ kind: 'card', id: card.id, comments: 'write' })
      return
    }
    if (card && singleKeys && matchesKeyboardEvent(nativeEvent, 'M')) {
      if (event.repeat) return
      event.preventDefault()
      show({ kind: 'move', id: card.id })
      return
    }
    if (event.ctrlKey || event.metaKey || event.altKey) return
    if (!event.key.startsWith('Arrow') && event.key !== 'Home' && event.key !== 'End') return
    event.preventDefault()
    if (event.shiftKey && event.repeat) return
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
          className="flex min-h-0 w-full flex-1 max-sm:snap-x max-sm:snap-proximity scroll-px-3.5 overflow-x-auto overflow-y-hidden overscroll-x-contain [--list-gap:0.875rem] [scrollbar-width:thin] [scrollbar-color:#6f706e35_transparent] data-[dragging=true]:snap-none md:scroll-pl-20 md:[--list-gap:1rem] compact:md:[--list-gap:0.625rem]"
          data-dragging={!!dragging}
        >
          {/* Chat changes the scrollport, while lists keep their full-board widths. */}
          <div className="flex h-full w-screen shrink-0 items-start gap-(--list-gap) px-3.5 pt-1.5 md:pr-5 md:pl-20">
            <SortableContext
              items={order.map((list) => list.id)}
              strategy={horizontalListSortingStrategy}
            >
              {order.map((list) => (
                <Column
                  key={list.id}
                  list={list}
                  items={groups.get(list.id) ?? []}
                  all={unfiltered.get(list.id) ?? []}
                  disabled={!!pending}
                  landed={landed?.listId === list.id ? landed.id : undefined}
                  move={(index) => void move(listMove(lists, list.id, index), true)}
                  navigate={navigate}
                />
              ))}
            </SortableContext>
            {/* As wide as a column and as tall as a column heading, so it reads
                as the board's last column rather than a stray button. */}
            <button
              type="button"
              className="flex h-10 w-[82vw] shrink-0 snap-start items-center justify-center gap-1.5 rounded-[14px] border border-dashed border-ink/20 bg-white/50 text-[13px] font-medium text-muted transition-colors hover:border-ink/30 hover:bg-white/80 hover:text-ink sm:w-auto sm:max-w-80 compact:sm:max-w-68 compact:sm:basis-60 sm:flex-[1_0_clamp(16rem,calc(25%_-_3rem),18.5rem)]"
              onClick={() => show({ kind: 'list' })}
            >
              <Plus size={17} /> Add a list
            </button>
          </div>
        </motion.main>
        {/* Sortable moves the real column under the pointer when no overlay is mounted. */}
        {(!dragging || active) && (
          <DragOverlay
            className="pointer-events-none"
            dropAnimation={reduceMotion ? null : landCard}
          >
            {active && (
              <div
                aria-hidden="true"
                className="card-surface lifted-card"
                style={destination && listStyle(destination)}
              >
                <CardFace card={active} today={today} roster={roster} />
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
  all,
  disabled,
  landed,
  move,
  navigate,
}: {
  list: BoardList
  items: Card[]
  all: Card[]
  disabled: boolean
  landed?: string
  move: (index: number) => void
  navigate: Navigate
}) {
  const { lists, show, singleKeys } = useWorkspace()
  const [composing, setComposing] = useState(false)
  const reduceMotion = useReducedMotion()
  const done = all.filter((card) => card.completed).length
  const sortable = lists.length > 1
  const {
    listeners,
    setActivatorNodeRef,
    node,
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
    transition: reduceMotion ? null : { duration: 140, easing: `cubic-bezier(${glide.ease})` },
  })

  // Animate only the vertical lift. Sorting owns the horizontal transform,
  // and moving the section in the DOM can interrupt a CSS transition on drop.
  const lifted = useRef(false)
  useLayoutEffect(() => {
    if (lifted.current === isDragging) return
    lifted.current = isDragging
    if (reduceMotion) return
    const animation = node.current?.animate([{ translate: '0 0' }, { translate: '0 -3px' }], {
      direction: isDragging ? 'normal' : 'reverse',
      duration: 130,
      easing: 'ease-out',
      fill: isDragging ? 'forwards' : 'none',
    })
    return () => animation?.cancel()
  }, [isDragging, node, reduceMotion])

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
      className="relative flex h-full w-[82vw] min-w-0 flex-none snap-start flex-col sm:w-auto sm:max-w-80 compact:sm:max-w-68 compact:sm:basis-60 sm:flex-[1_0_clamp(16rem,calc(25%_-_3rem),18.5rem)] data-[lifted=true]:z-10 data-[lifted=true]:cursor-grabbing data-[lifted=true]:rounded-2xl data-[lifted=true]:shadow-[0_28px_60px_-26px_rgba(37,37,35,0.55)] data-[lifted=true]:ring-1 data-[lifted=true]:ring-ink/10"
      style={{
        ...listStyle(list),
        transform: transform ? `translate3d(${offset},0,0)` : undefined,
        transition: transform ? transition : undefined,
        willChange: transform ? 'transform' : undefined,
      }}
    >
      <header
        data-landed={!!landed}
        className="list-heading mb-2.5 compact:mb-1.5 compact:pointer-fine:h-9 flex h-10 shrink-0 items-center rounded-[14px] pr-1 pl-1.5 shadow-card ring-1 ring-ink/5 backdrop-blur-sm transition-colors duration-300 data-[landed=true]:bg-white/85 data-[landed=true]:text-accent [&>button]:size-7 pointer-coarse:[&>button]:size-9"
      >
        <h2 className="min-w-0 flex-1">
          <button
            type="button"
            ref={setActivatorNodeRef}
            {...listeners}
            data-list-handle
            aria-describedby={attributes['aria-describedby']}
            aria-keyshortcuts={`Shift+ArrowLeft Shift+ArrowRight Alt+ArrowLeft Alt+ArrowRight${singleKeys ? ' N' : ''}`}
            aria-label={list.title}
            title={
              sortable
                ? `${list.title} · Drag or Shift + arrows to reorder, click to edit`
                : 'Edit list'
            }
            className={twMerge(
              'flex h-9 w-full items-center gap-2 rounded-[10px] px-1.5 text-left font-account text-[15px] font-[660] tracking-tight select-none hover:bg-ink/5 [-webkit-touch-callout:none]',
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
            <span
              title={`${done} of ${all.length} completed · ${items.length} visible`}
              className={twMerge(
                'min-w-5 shrink-0 rounded-full bg-white/80 px-1.5 text-center font-sans text-xs/5 font-semibold text-muted tabular-nums',
                done > 0 && done === all.length && 'bg-success text-white',
              )}
            >
              {done > 0 ? `${done}/${all.length}` : items.length}
            </span>
          </button>
        </h2>
        <Button
          variant="icon"
          data-new-card
          title={singleKeys ? 'Add card (N)' : 'Add card'}
          aria-label={`Add card to ${list.title}`}
          onClick={add}
        >
          <Plus size={16} />
        </Button>
        <ListMenu completed={done} list={list} add={add} move={move} disabled={disabled} />
      </header>
      <CardStack list={list}>
        {items.map((card, index) => (
          <CardTile
            key={card.id}
            index={index}
            card={card}
            list={list}
            disabled={disabled}
            landed={landed === card.id}
            navigate={navigate}
          />
        ))}
      </CardStack>
      <div className="shrink-0 pb-4">
        {composing ? (
          <CardComposer listId={list.id} close={() => setComposing(false)} />
        ) : (
          <button
            type="button"
            className={twMerge(
              'flex h-9 w-full items-center justify-center gap-2.5 rounded-xl bg-white/70 px-3.5 compact:px-2.5 compact:pointer-fine:h-8 text-[13px] font-medium text-ink/75 hover:bg-white hover:text-ink pointer-coarse:min-h-11',
              !items.length && 'h-11 border border-dashed border-ink/20 bg-white/60',
            )}
            data-new-card
            onClick={add}
          >
            <Plus size={15} /> Add a card
          </button>
        )}
      </div>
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
      className="relative -mx-2 -mt-1 mb-1 flex min-h-0 flex-col gap-2 compact:gap-1.5 mask-b-from-[calc(100%-0.5rem)] overflow-x-hidden overflow-y-auto overscroll-y-contain px-2 pt-1 pb-2 empty:pb-0 [scrollbar-width:thin] [scrollbar-color:transparent_transparent] hover:[scrollbar-color:#20221e22_transparent]"
    >
      {children}
    </motion.div>
  )
}

function CardTile({
  card,
  index,
  list,
  disabled,
  landed,
  navigate,
}: {
  card: Card
  index: number
  list: BoardList
  disabled: boolean
  landed: boolean
  navigate: Navigate
}) {
  const { show, submit, notify, today, singleKeys, roster } = useWorkspace()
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
      const { change } = await submit({
        type: 'card.update',
        id: card.id,
        version: card.version,
        fields: { completed: !card.completed },
      })
      if (change.kind === 'card.put') {
        notify(card.completed ? 'Card reopened' : 'Card completed', () => {
          void submit({
            type: 'card.update',
            id: card.id,
            version: change.card.version,
            fields: { completed: card.completed },
          }).catch((error) => notify(errorText(error)))
        })
      }
    } catch (error) {
      notify(errorText(error))
    }
  }

  return (
    <motion.div
      // Animate reordering within a list. When the column moves, its transform
      // already carries the card and a second layout animation would trail it.
      layoutDependency={index}
      layout={isDragging ? false : 'position'}
      ref={dropRef}
      data-card-id={card.id}
      data-landed={landed || undefined}
      className={twMerge(
        'group relative shrink-0 rounded-xl transition-shadow duration-300',
        landed && 'ring-2 ring-accent/50 shadow-float',
        isDragging && 'bg-accent/[0.07] ring-1 ring-inset ring-accent/25',
      )}
    >
      <article
        className="card-surface hover:border-stone-300 data-[dragging=true]:opacity-0"
        data-dragging={isDragging}
        ref={setNodeRef}
      >
        <CardFace
          card={card}
          roster={roster}
          today={today}
          actions={{
            open: {
              ...listeners,
              'aria-keyshortcuts': `Shift+ArrowUp Shift+ArrowDown Shift+ArrowLeft Shift+ArrowRight Alt+ArrowLeft Alt+ArrowRight${singleKeys ? ' C M N' : ''}`,
              onKeyDown: (event) => navigate(event, list, card),
              onClick: () => show({ kind: 'card', id: card.id }),
            },
            toggle,
            discuss: () => show({ kind: 'card', id: card.id, comments: 'read' }),
            activate: () => show({ kind: 'card', id: card.id }),
          }}
        />
      </article>
    </motion.div>
  )
}
