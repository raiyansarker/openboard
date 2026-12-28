import { type KeyboardEvent, lazy, Suspense, useEffect, useRef, useState } from 'react'
import { noFilter, type Panel, useWorkspace } from '../client/workspace'
import type { BoardList, Card } from '../domain/model'
import { BoardMark } from './boards'
import {
  Check,
  Copy,
  Edit,
  Filter,
  Globe,
  HelpIcon,
  LinkIcon,
  ListPlus,
  ListTodo,
  MoveHorizontal,
  PlusSquare,
  Search,
  ShareIcon,
  Sliders,
  Trash,
} from './icons'
import { ListAppearance } from './list-menu'
import { ListMark, Modal, OperationButtons, useOperation } from './primitives'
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
    <Modal icon={Sliders} title="Board settings" onDismiss={close}>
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
  const { submit, show } = useWorkspace()
  // Untouched fields follow live updates while the editor is open.
  const [draft, setDraft] = useState<Partial<Pick<BoardList, 'title' | 'color' | 'icon'>>>({})
  const title = draft.title ?? list?.title ?? ''
  const color = draft.color ?? list?.color ?? 'blue'
  const icon = draft.icon ?? list?.icon ?? 'none'
  const { busy, error, run } = useOperation()
  const close = () => show(null)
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
            else if (title !== list.title || color !== list.color || icon !== list.icon) {
              await submit({ type: 'list.update', id: list.id, ...draft })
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
            onChange={(e) => setDraft({ ...draft, title: e.target.value })}
          />
        </label>
        <div className="flex flex-wrap gap-2">
          <ListAppearance
            color={color}
            icon={icon}
            change={(patch) => setDraft({ ...draft, ...patch })}
          />
        </div>
        {error}
        <OperationButtons busy={busy} onCancel={close}>
          {list ? 'Save' : 'Add list'}
        </OperationButtons>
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
    <Modal icon={PlusSquare} title="New card" onDismiss={close}>
      <PanelForm
        className="gap-3"
        onSubmit={(e) => {
          e.preventDefault()
          if (!title.trim()) return
          void run(async () => {
            await submit({ type: 'card.create', title, listId: list })
            setFilter(noFilter)
            close()
          })
        }}
      >
        <input
          data-focus
          aria-label="Card title"
          required
          maxLength={240}
          placeholder="Card title"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
        />
        {error}
        <div className="flex items-center gap-2">
          <select
            aria-label="List"
            className="flex-1 truncate"
            value={list}
            onChange={(e) => setList(e.target.value)}
          >
            {lists.map((item) => (
              <option key={item.id} value={item.id}>
                {item.title}
              </option>
            ))}
          </select>
          <Button type="submit" disabled={busy || !title.trim()}>
            Add card
          </Button>
        </div>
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
    <Modal icon={MoveHorizontal} title="Move card" onDismiss={close}>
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
      <Trash size={17} />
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
    <Modal icon={Trash} title={`Delete ${type}?`} onDismiss={close}>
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
  function navigate(event: KeyboardEvent<HTMLFieldSetElement>) {
    if (event.nativeEvent.isComposing || event.altKey || event.ctrlKey || event.metaKey) return
    const entries = Array.from(event.currentTarget.querySelectorAll<HTMLElement>('input, button'))
    const current = entries.indexOf(event.target as HTMLElement)
    if (event.key === 'Enter' && current === 0) {
      event.preventDefault()
      entries[1]?.click()
    }
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return
    event.preventDefault()
    const step = event.key === 'ArrowDown' ? 1 : -1
    entries[(current + step + entries.length) % entries.length]?.focus()
  }

  return (
    <Modal icon={Search} title="Search cards" onDismiss={() => show(null)}>
      <fieldset className="flex min-w-0 flex-col gap-5" onKeyDown={navigate}>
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
      </fieldset>
    </Modal>
  )
}

function Filters() {
  const { filter, setFilter, show, cards } = useWorkspace()
  const labels = [...new Set(cards.flatMap((card) => card.labels.map((l) => l.name)))].sort()
  const [options, setOptions] = useState(filter)
  const close = () => show(null)
  return (
    <Modal icon={Filter} title="Filter cards" onDismiss={close}>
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
    <Modal icon={ShareIcon} title="Share board" onDismiss={() => show(null)}>
      <div className="space-y-5">
        <div className="flex items-center gap-3">
          <BoardMark id={board.id} className="h-12 w-17 rounded-xl" />
          <div className="min-w-0">
            <h3 className="text-base font-bold tracking-tight wrap-anywhere">{board.title}</h3>
            <div className="mt-0.5 flex items-center gap-1.5 text-[13px] text-muted">
              <Globe size={14} /> Public board
            </div>
          </div>
        </div>
        <div>
          <div className="mb-2 flex items-center justify-between gap-2">
            <span className="text-[13px] font-semibold">Anyone with the link</span>
            <span className="flex items-center gap-1.5 text-xs font-medium text-muted">
              <Edit size={13} /> Can edit
            </span>
          </div>
          <div className="flex items-center gap-1 rounded-xl border border-line bg-soft p-1 focus-within:border-accent/50">
            <LinkIcon size={16} className="ml-2 text-muted" />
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

const shortcuts = [
  ['Navigate lists and cards', '← ↑ ↓ →'],
  ['Jump to first or last', 'Home / End'],
  ['Move a list or card', 'Shift + arrows'],
  ['Open a card or edit a list', 'Enter'],
  ['Move card to a position', 'M'],
  ['Add a card', 'N'],
  ['Search cards', '⌘ / Ctrl + K'],
  ['Switch boards', 'B'],
  ['Cancel or close', 'Esc'],
  ['Keyboard shortcuts', '?'],
] as const

function Help() {
  const { show } = useWorkspace()
  return (
    <Modal icon={HelpIcon} title="Using OpenBoard" onDismiss={() => show(null)}>
      <div className="space-y-4">
        <p>
          Drag a list by its heading or drag a card into place. On touchscreens, hold briefly before
          dragging. Use the three dots to change a list’s color or icon.
        </p>
        <p>
          Press an arrow key to start navigating. Press N in a list to add cards there. Enter adds a
          card and keeps the field ready for the next one.
        </p>
        <dl className="space-y-3 border-t border-line pt-4">
          {shortcuts.map(([action, keys]) => (
            <div key={action} className="flex items-center justify-between gap-2">
              <dt>{action}</dt>
              <dd className="shrink-0">
                <kbd>{keys}</kbd>
              </dd>
            </div>
          ))}
        </dl>
      </div>
    </Modal>
  )
}
