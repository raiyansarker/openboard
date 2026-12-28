import {
  closestCenter,
  DndContext,
  type DragEndEvent,
  PointerSensor,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
} from '@dnd-kit/core'
import {
  ArrowRightLeft,
  Check,
  CircleHelp,
  Copy,
  Globe2,
  GripVertical,
  Link2,
  ListFilter,
  ListPlus,
  ListTodo,
  PencilLine,
  Search,
  Settings2,
  Share2,
  SquarePlus,
  Trash2,
} from 'lucide-react'
import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import { noFilter, type Panel, useWorkspace } from '../client/workspace'
import type { BoardList, Card, ListIcon } from '../domain/model'
import { beforeAt } from '../domain/order'
import { BoardMark } from './boards'
import { IconPicker } from './list-icons'
import { ListMark, Modal, OperationButtons, Swatches, useOperation } from './primitives'
import { Button, CheckLine, Hint, PanelForm } from './ui'

const CardEditor = lazy(() => import('./card-editor'))

export function Panels({ panel }: { panel: Exclude<Panel, { kind: 'boards' }> }) {
  const { board, cards, lists, show } = useWorkspace()
  const close = () => show(null)
  const list = 'id' in panel ? lists.find((item) => item.id === panel.id) : undefined
  const card = 'id' in panel ? cards.find((item) => item.id === panel.id) : undefined
  const missing = (
    <Modal title="Item removed" onDismiss={close}>
      <p>This item is no longer on the board.</p>
    </Modal>
  )
  switch (panel.kind) {
    case 'settings':
      return <Settings />
    case 'search':
      return <FindCard />
    case 'filter':
      return <Filters />
    case 'help':
      return <Help />
    case 'share':
      return <Share />
    case 'new-card':
      return <NewCard listId={panel.listId} />
    case 'list':
      return panel.id && !list ? missing : <EditList list={list} />
    case 'card':
      return card ? (
        <Modal title="Card details" onDismiss={close} wide>
          <Suspense
            fallback={
              <div className="grid h-full place-items-center" role="status">
                <Hint>Opening card…</Hint>
              </div>
            }
          >
            <CardEditor card={card} />
          </Suspense>
        </Modal>
      ) : (
        missing
      )
    case 'move':
      return card ? <MoveCard card={card} /> : missing
    case 'delete-board':
      return <DeleteItem type="board" id={board.id} title={board.title} />
    case 'delete-list':
      return list ? <DeleteItem type="list" id={list.id} title={list.title} /> : missing
    case 'delete-card':
      return card ? <DeleteItem type="card" id={card.id} title={card.title} /> : missing
  }
}

function Settings() {
  const { board, submit, show } = useWorkspace()
  const [title, setTitle] = useState(board.title)
  const { busy, error, run } = useOperation()
  const close = () => show(null)
  return (
    <Modal icon={Settings2} title="Board settings" onDismiss={close}>
      <PanelForm
        onSubmit={(e) => {
          e.preventDefault()
          void run(async () => {
            await submit({ type: 'board.rename', title })
            close()
          })
        }}
      >
        <label>
          Board name
          <input
            data-focus
            value={title}
            required
            maxLength={100}
            onChange={(e) => setTitle(e.target.value)}
          />
        </label>
        <Hint>This is a public board. Anyone can open and edit it.</Hint>
        {error}
        <div className="flex items-center justify-between gap-2">
          <DeleteButton kind="delete-board" id={board.id} />
          <OperationButtons onCancel={close} busy={busy}>
            Save
          </OperationButtons>
        </div>
      </PanelForm>
    </Modal>
  )
}

function EditList({ list }: { list?: BoardList }) {
  const { lists, submit, show } = useWorkspace()
  const [title, setTitle] = useState(list?.title ?? '')
  const [color, setColor] = useState(list?.color ?? 'blue')
  const [icon, setIcon] = useState<ListIcon>(list?.icon ?? 'none')
  const { busy, error, run } = useOperation()
  const close = () => show(null)
  const index = lists.findIndex((other) => other.id === list?.id)
  const [position, setPosition] = useState(index)
  return (
    <Modal
      icon={list ? ListTodo : ListPlus}
      title={list ? 'Edit list' : 'New list'}
      onDismiss={close}
    >
      <PanelForm
        onSubmit={(e) => {
          e.preventDefault()
          void run(async () => {
            if (!list) await submit({ type: 'list.create', title, color, icon })
            else {
              if (title !== list.title || color !== list.color || icon !== list.icon) {
                await submit({ type: 'list.update', id: list.id, title, color, icon })
              }
              if (index !== position) {
                await submit({
                  type: 'list.move',
                  id: list.id,
                  beforeId: beforeAt(lists, list.id, position),
                })
              }
            }
            close()
          })
        }}
      >
        <label>
          List name
          <input
            data-focus
            required
            maxLength={100}
            placeholder="List name"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
          />
        </label>
        <fieldset>
          <legend>List color</legend>
          <Swatches value={color} onSelect={setColor} />
        </fieldset>
        <fieldset>
          <legend>List icon</legend>
          <IconPicker value={icon} onSelect={setIcon} />
        </fieldset>
        {list && lists.length > 1 && (
          <fieldset>
            <legend>Position</legend>
            <PositionPicker
              lists={lists}
              currentId={list.id}
              value={position}
              onChange={setPosition}
            />
          </fieldset>
        )}
        {error}
        <div className="flex items-center justify-between gap-2">
          {list && <DeleteButton kind="delete-list" id={list.id} />}
          <OperationButtons busy={busy} onCancel={close}>
            {list ? 'Save' : 'Add list'}
          </OperationButtons>
        </div>
      </PanelForm>
    </Modal>
  )
}

function NewCard({ listId }: { listId?: string }) {
  const { lists, show, submit, setFilter } = useWorkspace()
  const [list, setList] = useState(listId ?? lists[0]?.id ?? '')
  const [title, setTitle] = useState('')
  const { busy, run, error } = useOperation()
  const close = () => show(null)
  if (!lists.length) return <EditList />
  return (
    <Modal icon={SquarePlus} title="New card" onDismiss={close}>
      <PanelForm
        onSubmit={(e) => {
          e.preventDefault()
          void run(async () => {
            await submit({ type: 'card.create', title, listId: list })
            setFilter(noFilter)
            close()
          })
        }}
      >
        <label>
          Card title
          <input
            data-focus
            required
            maxLength={240}
            placeholder="What needs doing?"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
          />
        </label>
        <label>
          List
          <select value={list} onChange={(e) => setList(e.target.value)}>
            {lists.map((item) => (
              <option key={item.id} value={item.id}>
                {item.title}
              </option>
            ))}
          </select>
        </label>
        {error}
        <OperationButtons busy={busy} onCancel={close}>
          Add card
        </OperationButtons>
      </PanelForm>
    </Modal>
  )
}

function MoveCard({ card }: { card: Card }) {
  const { show, lists, cards, submit } = useWorkspace()
  const [listId, setListId] = useState(card.listId)
  const siblings = cards.filter((item) => item.listId === listId && item.id !== card.id)
  const [beforeId, setBeforeId] = useState(
    siblings.find((item) => item.position > card.position)?.id ?? '',
  )
  const { busy, error, run } = useOperation()
  const close = () => show(null)
  return (
    <Modal icon={ArrowRightLeft} title="Move card" onDismiss={close}>
      <PanelForm
        onSubmit={(e) => {
          e.preventDefault()
          void run(async () => {
            await submit({ type: 'card.move', id: card.id, listId, beforeId: beforeId || null })
            close()
          })
        }}
      >
        <Hint>{card.title}</Hint>
        <label>
          Destination list
          <select
            value={listId}
            onChange={(e) => {
              setListId(e.target.value)
              setBeforeId('')
            }}
          >
            {lists.map((item) => (
              <option key={item.id} value={item.id}>
                {item.title}
              </option>
            ))}
          </select>
        </label>
        <label>
          Position
          <select value={beforeId} onChange={(e) => setBeforeId(e.target.value)}>
            {siblings.map((item, i) => (
              <option key={item.id} value={item.id}>
                {i + 1} · Before {item.title}
              </option>
            ))}
            <option value="">{siblings.length + 1} · End of list</option>
          </select>
        </label>
        {error}
        <OperationButtons busy={busy} onCancel={close}>
          Move card
        </OperationButtons>
      </PanelForm>
    </Modal>
  )
}

export function DeleteButton({
  kind,
  id,
}: {
  kind: 'delete-board' | 'delete-list' | 'delete-card'
  id: string
}) {
  const { show } = useWorkspace()
  return (
    <Button
      variant="danger"
      title="Delete"
      aria-label={kind.replace('-', ' ')}
      onClick={() => show({ kind, id })}
    >
      <Trash2 size={17} />
    </Button>
  )
}

function DeleteItem({
  type,
  id,
  title,
}: {
  type: 'card' | 'list' | 'board'
  id: string
  title: string
}) {
  const { show, submit } = useWorkspace()
  const { busy, error, run } = useOperation()
  const close = () => show(null)
  return (
    <Modal icon={Trash2} title={`Delete ${type}?`} onDismiss={close}>
      <div className="flex flex-col gap-5">
        <p>
          “{title}”{type !== 'card' && ' and all its contents'} will be permanently removed for
          everyone.
        </p>
        {error}
        <div className="ml-auto flex items-center justify-end gap-2">
          <Button data-focus variant="secondary" onClick={close}>
            Cancel
          </Button>
          <Button
            variant="destructive"
            disabled={busy}
            onClick={() =>
              run(async () => {
                if (type === 'board') {
                  await submit({ type: 'board.delete' })
                  window.location.assign('/')
                } else {
                  await submit({ type: type === 'list' ? 'list.delete' : 'card.delete', id })
                  close()
                }
              })
            }
          >
            Delete {type}
          </Button>
        </div>
      </div>
    </Modal>
  )
}

function FindCard() {
  const { show, cards, lists } = useWorkspace()
  const [query, setQuery] = useState('')
  const results = cards.filter((card) =>
    [
      card.title,
      card.description,
      ...card.labels.map((label) => label.name),
      ...card.checklist.map((item) => item.text),
    ]
      .join(' ')
      .toLowerCase()
      .includes(query.trim().toLowerCase()),
  )
  return (
    <Modal icon={Search} title="Search cards" onDismiss={() => show(null)}>
      <div className="flex flex-col gap-5">
        <label className="relative [&>svg]:absolute [&>svg]:top-3 [&>svg]:left-3 [&>svg]:text-muted [&>input]:pl-10">
          <Search size={17} />
          <input
            data-focus
            type="search"
            placeholder="Search this board"
            aria-label="Search this board"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </label>
        <div className="flex max-h-[50dvh] flex-col gap-1 overflow-y-auto overscroll-contain">
          {!results.length && <p>No matching cards.</p>}
          {results.map((card) => (
            <button
              key={card.id}
              type="button"
              className="flex w-full items-center gap-3 rounded-xl px-3 py-3 text-left font-medium hover:bg-soft focus-visible:-outline-offset-2 [&>span]:flex-1 [&>span]:wrap-anywhere [&>small]:max-w-1/3 [&>small]:truncate [&>small]:text-muted"
              onClick={() => show({ kind: 'card', id: card.id })}
            >
              <ListMark color={lists.find((list) => list.id === card.listId)?.color ?? 'gray'} />
              <span>{card.title}</span>
              <small>{lists.find((list) => list.id === card.listId)?.title}</small>
            </button>
          ))}
        </div>
      </div>
    </Modal>
  )
}

function Filters() {
  const { filter, setFilter, show, cards } = useWorkspace()
  const labels = [...new Set(cards.flatMap((card) => card.labels.map((l) => l.name)))].sort()
  const [options, setOptions] = useState(filter)
  const close = () => show(null)
  return (
    <Modal icon={ListFilter} title="Filter cards" onDismiss={close}>
      <PanelForm
        onSubmit={(e) => {
          e.preventDefault()
          setFilter(options)
          close()
        }}
      >
        <label>
          Completion
          <select
            value={options.done}
            onChange={(e) =>
              setOptions({
                ...options,
                done: e.target.value as typeof options.done,
              })
            }
          >
            <option value="all">All cards</option>
            <option value="open">Incomplete</option>
            <option value="done">Complete</option>
          </select>
        </label>
        <label>
          Label
          <select
            value={options.label}
            onChange={(e) => setOptions({ ...options, label: e.target.value })}
          >
            <option value="">All labels</option>
            {labels.map((label) => (
              <option key={label}>{label}</option>
            ))}
          </select>
        </label>
        <CheckLine
          checked={options.dated}
          onChange={(e) => setOptions({ ...options, dated: e.target.checked })}
        >
          Has a due date
        </CheckLine>
        <div className="ml-auto flex items-center justify-end gap-2">
          <Button
            variant="secondary"
            onClick={() => {
              setFilter(noFilter)
              close()
            }}
          >
            Clear
          </Button>
          <Button type="submit">Apply filters</Button>
        </div>
      </PanelForm>
    </Modal>
  )
}

function Share() {
  const { board, show } = useWorkspace()
  const input = useRef<HTMLInputElement>(null)
  const [feedback, setFeedback] = useState<'copied' | 'manual'>()
  const url = new URL(`/b/${board.id}`, window.location.origin).href

  useEffect(() => {
    if (feedback !== 'copied') return
    const timer = setTimeout(() => setFeedback(undefined), 2500)
    return () => clearTimeout(timer)
  }, [feedback])

  async function copy() {
    try {
      await navigator.clipboard.writeText(url)
      setFeedback('copied')
    } catch {
      input.current?.focus()
      input.current?.select()
      setFeedback('manual')
    }
  }

  return (
    <Modal icon={Share2} title="Share board" onDismiss={() => show(null)}>
      <div className="space-y-5">
        <div className="flex items-center gap-3">
          <BoardMark id={board.id} className="h-12 w-17 rounded-xl" />
          <div className="min-w-0">
            <h3 className="text-base font-bold tracking-tight wrap-anywhere">{board.title}</h3>
            <div className="mt-0.5 flex items-center gap-1.5 text-[13px] text-muted">
              <Globe2 size={14} /> Public board
            </div>
          </div>
        </div>
        <div>
          <div className="mb-2 flex items-center justify-between gap-2">
            <span className="text-[13px] font-semibold">Anyone with the link</span>
            <span className="flex items-center gap-1.5 text-xs font-medium text-muted">
              <PencilLine size={13} /> Can edit
            </span>
          </div>
          <div className="flex items-center gap-1 rounded-xl border border-line bg-soft p-1 focus-within:border-accent/50">
            <Link2 size={16} className="ml-2 text-muted" />
            <input
              aria-label="Board link"
              ref={input}
              className="min-h-9 truncate rounded-md border-none bg-transparent px-1 py-1 text-[13px] focus:ring-0 md:text-[13px]"
              readOnly
              value={url}
              onFocus={(e) => e.target.select()}
              onClick={(e) => e.currentTarget.select()}
            />
            <Button
              onClick={copy}
              className={
                feedback === 'copied'
                  ? 'min-h-9 whitespace-nowrap bg-success hover:bg-success'
                  : 'min-h-9 whitespace-nowrap'
              }
            >
              {feedback === 'copied' ? (
                <>
                  <Check size={15} />
                  Copied
                </>
              ) : (
                <>
                  <Copy size={15} />
                  Copy link
                </>
              )}
            </Button>
          </div>
          <p
            role="status"
            className={feedback === 'manual' ? 'mt-2 text-[13px] text-muted' : 'sr-only'}
          >
            {feedback === 'manual'
              ? 'The link is selected. Copy it to share this board.'
              : feedback === 'copied'
                ? 'Board link copied'
                : ''}
          </p>
        </div>
      </div>
    </Modal>
  )
}

function Help() {
  const { show } = useWorkspace()
  return (
    <Modal icon={CircleHelp} title="Using OpenBoard" onDismiss={() => show(null)}>
      <div className="flex flex-col gap-5">
        <p>
          Open a card to edit it, add a checklist or choose a cover. Drag it between lists or use
          Move card to pick its position.
        </p>
        <p>
          Use the menu beside a list name to rename or reorder it. Select the board name to switch
          boards or create one.
        </p>
        <dl className="grid grid-cols-[1fr_auto] items-center gap-4 border-t border-line pt-4 text-left [&_dd]:text-right">
          <dt>All boards</dt>
          <dd>
            <kbd>B</kbd>
          </dd>
          <dt>New card</dt>
          <dd>
            <kbd>N</kbd>
          </dd>
          <dt>Search cards</dt>
          <dd>
            <kbd>⌘ / Ctrl + K</kbd>
          </dd>
          <dt>Keyboard shortcuts</dt>
          <dd>
            <kbd>?</kbd>
          </dd>
        </dl>
      </div>
    </Modal>
  )
}

function PositionPicker({
  lists,
  currentId,
  value,
  onChange,
}: {
  lists: BoardList[]
  currentId: string
  value: number
  onChange: (index: number) => void
}) {
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 4 } }))
  function drop(event: DragEndEvent) {
    const over = event.over?.id
    if (typeof over !== 'string') return
    const index = lists.findIndex((item) => item.id === over)
    if (index >= 0) onChange(index)
  }
  return (
    <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={drop}>
      <ul className="flex flex-col gap-1">
        {lists.map((item, index) => (
          <PositionSlot
            key={item.id}
            id={item.id}
            label={item.title}
            index={index}
            draggable={item.id === currentId}
            target={value === index}
          />
        ))}
      </ul>
    </DndContext>
  )
}

function PositionSlot({
  id,
  label,
  index,
  draggable,
  target,
}: {
  id: string
  label: string
  index: number
  draggable: boolean
  target: boolean
}) {
  const { setNodeRef: dropRef, isOver } = useDroppable({ id })
  const {
    attributes,
    listeners,
    setNodeRef: dragRef,
    transform,
    isDragging,
  } = useDraggable({ id: `move-${id}`, disabled: !draggable })
  return (
    <li
      ref={dropRef}
      className={`flex items-center gap-2 rounded-lg border px-2 py-1.5 text-[13px] ${
        isOver ? 'border-accent/60 bg-accent/5' : 'border-line/70'
      } ${isDragging ? 'z-10 shadow-md' : ''}`}
    >
      <span className="w-4 text-center text-xs text-muted">{index + 1}</span>
      <span className={`min-w-0 flex-1 truncate ${target ? 'font-semibold text-accent' : ''}`}>
        {label}
      </span>
      {draggable && (
        <button
          type="button"
          ref={dragRef}
          style={
            transform
              ? { transform: `translate3d(${transform.x}px, ${transform.y}px, 0)` }
              : undefined
          }
          className="cursor-grab touch-none rounded p-1 text-muted hover:bg-soft active:cursor-grabbing"
          aria-label="Drag to reorder"
          {...attributes}
          {...listeners}
        >
          <GripVertical size={15} />
        </button>
      )}
    </li>
  )
}
