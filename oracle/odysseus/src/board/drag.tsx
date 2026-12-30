import {
  DndContext,
  DragOverlay,
  MouseSensor,
  TouchSensor,
  useSensor,
  useSensors,
  useDraggable,
  useDroppable,
  type CollisionDetection,
} from '@dnd-kit/core'
import { useState, type CSSProperties, type ReactNode } from 'react'
import type { BoardList, Card, Snapshot } from '../api'
import { destination, MoveButton, type Movement, type Item } from './movement'
import { ListIconGlyph } from './list-icons'
import { listPalette } from './palette'
import { CardFace } from './card-face'
import { Check } from './icons'
import type { Participant } from '../board-events'

// Measure unmodified, visible slots. A thin insertion line leaves their
// positions stable even while the board or a long column is scrolling.
const locate: CollisionDetection = ({ active, droppableContainers, pointerCoordinates }) => {
  if (!pointerCoordinates) return []
  const { x, y } = pointerCoordinates
  const isList = active.data.current?.kind === 'list'
  const lists = droppableContainers
    .filter((slot) => slot.data.current?.kind === 'list' && slot.node.current !== null)
    .map((slot) => ({
      slot,
      box: slot.node.current!.getBoundingClientRect(),
    }))
    .sort((a, b) => a.box.left - b.box.left)
  if (!lists.length) return []
  if (isList) {
    const first = lists[0]!.box
    const last = lists[lists.length - 1]!.box
    const floor = Math.max(...lists.map((list) => list.box.bottom), first.top + 130)
    if (x < first.left - 12 || x > last.right + 80 || y < first.top - 12 || y > floor) return []
    const before = lists.find(
      ({ slot, box }) => slot.id !== active.id && x < box.left + box.width / 2,
    )
    return [{ id: before?.slot.id ?? 'after-lists' }]
  }
  const column = lists.find(
    ({ box }) =>
      x >= box.left - 8 &&
      x <= box.right + 8 &&
      y >= box.top &&
      y <= Math.max(box.bottom, box.top + 190),
  )
  if (!column) return []
  for (const tile of column.slot.node.current!.querySelectorAll<HTMLElement>('[data-card]')) {
    const id = tile.dataset.card
    if (!id || active.id === id) continue
    const box = tile.getBoundingClientRect()
    if (y < box.top + box.height / 2) return [{ id }]
  }
  return [{ id: column.slot.id }]
}

export function DragBoard({
  view,
  actions,
  children,
}: {
  view: Snapshot
  actions: Movement
  children: ReactNode
}) {
  const [dragged, setDragged] = useState<Item>()
  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 230, tolerance: 8 } }),
  )
  function find(id: string) {
    return view.lists.find((list) => list.id === id) ?? view.cards.find((card) => card.id === id)
  }
  return (
    <DndContext
      id={'board-' + view.board.id}
      sensors={sensors}
      collisionDetection={locate}
      accessibility={{
        announcements: {
          onDragStart: ({ active }) => 'Moving ' + active.data.current?.title,
          onDragOver: ({ over }) =>
            over?.data.current?.title ? 'Over ' + over.data.current.title : undefined,
          onDragCancel: () => 'Move canceled.',
          onDragEnd: ({ over }) => (over ? 'Dropped.' : 'Move canceled.'),
        },
        screenReaderInstructions: {
          draggable: 'Open Move to choose a destination, or use Shift with the arrow keys.',
        },
      }}
      onDragStart={({ active }) => setDragged(find(String(active.id)))}
      onDragCancel={() => setDragged(undefined)}
      onDragEnd={({ active, over }) => {
        setDragged(undefined)
        const item = find(String(active.id))
        if (!item || !over) return
        const target = find(String(over.id))
        if ('listId' in item) {
          if (!target) return
          actions.move(
            'listId' in target
              ? destination(view, item, target.id, target.listId)
              : destination(view, item, null, target.id),
          )
        } else if (over.id === 'after-lists' || (target && !('listId' in target))) {
          actions.move(destination(view, item, target?.id ?? null))
        }
      }}
    >
      <div className="lanes" aria-label="Board lists" role="region" data-dragging={!!dragged}>
        {children}
      </div>
      <DragOverlay dropAnimation={null}>
        {dragged && <div className="drag-copy">{dragged.title}</div>}
      </DragOverlay>
    </DndContext>
  )
}

export function DraggableList({
  list,
  count,
  settings,
  actions,
  children,
}: {
  list: BoardList
  count: number
  settings: ReactNode
  actions: Movement
  children: ReactNode
}) {
  const data = { kind: 'list', title: list.title }
  const drag = useDraggable({ id: list.id, disabled: actions.busy, data })
  const drop = useDroppable({ id: list.id, data })
  const cardOver = drop.isOver && drop.active?.data.current?.kind === 'card'
  return (
    <section
      className="lane"
      ref={drop.setNodeRef}
      aria-labelledby={'lane-' + list.id}
      data-lifted={drag.isDragging}
      data-before-list={drop.isOver && !cardOver}
      data-append={cardOver}
      style={{ '--accent': listPalette[list.color] } as CSSProperties}
    >
      <div className="lane-title">
        <div className="list-grip" ref={drag.setNodeRef} {...drag.listeners}>
          <span className="lane-icon">
            {list.icon === 'none' ? <span /> : <ListIconGlyph icon={list.icon} size={18} />}
          </span>
          <h2 id={'lane-' + list.id}>{list.title}</h2>
          <span className="lane-count">{count}</span>
        </div>
        <MoveButton item={list} actions={actions} />
        {settings}
      </div>
      <div className="lane-cards">{children}</div>
    </section>
  )
}

export function DraggableCard({
  card,
  actions,
  assignee,
  open,
  toggle,
  busy,
}: {
  card: Card
  actions: Movement
  assignee?: Participant
  open: () => void
  toggle: () => void
  busy: boolean
}) {
  const data = { kind: 'card', title: card.title }
  const drag = useDraggable({ id: card.id, disabled: actions.busy, data })
  const drop = useDroppable({ id: card.id, data })
  return (
    <article
      className="task"
      data-card={card.id}
      data-completed={card.completed}
      data-lifted={drag.isDragging}
      data-before-card={drop.isOver}
      ref={drop.setNodeRef}
    >
      <button
        type="button"
        className="card-grip"
        ref={drag.setNodeRef}
        {...drag.listeners}
        onClick={open}
      >
        <CardFace card={card} assignee={assignee} />
      </button>
      <div className="task-actions">
        <button
          type="button"
          className="quiet toggle-card"
          disabled={busy}
          aria-pressed={card.completed}
          aria-label={'Complete ' + card.title}
          title={card.completed ? 'Reopen card' : 'Mark complete'}
          onClick={toggle}
        >
          <span>{card.completed && <Check size={12} />}</span>
        </button>
        <MoveButton item={card} actions={actions} />
      </div>
    </article>
  )
}

export function ListEnd({ children }: { children: ReactNode }) {
  const drop = useDroppable({ id: 'after-lists', data: { title: 'End of board' } })
  return (
    <div className="list-end" ref={drop.setNodeRef} data-before-list={drop.isOver}>
      {children}
    </div>
  )
}
