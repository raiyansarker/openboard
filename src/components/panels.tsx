import { formatForDisplay } from '@tanstack/react-hotkeys'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@ui-sdk/react/select'
import { lazy, Suspense, useState } from 'react'
import { navigateResults } from '../client/shortcuts'
import { noFilter, type Panel, useWorkspace } from '../client/workspace'
import type { BoardList, Card } from '../domain/model'
import { can } from '../domain/permissions'
import { AssigneePicker } from './assignee-picker'
import { Filter, HelpIcon, ListPlus, ListTodo, MoveHorizontal, Search, Trash } from './icons'
import { ListAppearance } from './list-menu'
import NewCard from './new-card'
import { ListMark, Modal, OperationButtons, useOperation } from './primitives'
import { Button, CheckLine, Hint, PanelForm } from './ui'

const CardEditor = lazy(() => import('./card-editor'))

// Shared styling for the SDK selects so they match the app's form inputs.
const selectTriggerClass =
  'flex min-h-10 w-full min-w-0 items-center justify-between gap-2 rounded-[10px] border border-line bg-white px-3 py-2 text-base font-normal text-ink outline-none transition-shadow focus:border-accent/70 focus:ring-3 focus:ring-accent/10'
const selectContentClass =
  'z-30 max-h-(--available-height) overflow-y-auto overscroll-contain rounded-2xl border border-line bg-white p-1.5 shadow-panel'

export function Panels({ panel }: { panel: Exclude<Panel, { kind: 'boards' | 'share' }> }) {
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
    case 'search':
      return <FindCard />
    case 'filter':
      return <Filters />
    case 'help':
      return <Help />
    case 'new-card':
      return lists.length ? <NewCard listId={panel.listId} /> : <EditList />
    case 'list':
      return panel.id && !list ? missing : <EditList list={list} />
    case 'card':
      return card ? (
        <Modal
          title="Card details"
          protectDraft
          onDismiss={close}
          wide
          finalFocus={`[data-card-id="${card.id}"] [data-open-card]`}
        >
          <Suspense
            fallback={
              <div className="grid h-full place-items-center" role="status">
                <Hint>Opening card…</Hint>
              </div>
            }
          >
            <CardEditor card={card} key={card.id} openComments={panel.comments} />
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
        <div className="space-y-1.5">
          <span className="block text-[13px] font-medium">Destination list</span>
          <Select
            value={listId}
            onValueChange={(value) => {
              if (!value) return
              setListId(value)
              setBeforeId('')
            }}
          >
            <SelectTrigger aria-label="Destination list" className={selectTriggerClass}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent className={selectContentClass}>
              {lists.map((item) => (
                <SelectItem key={item.id} value={item.id} label={item.title}>
                  {item.title}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-1.5">
          <span className="block text-[13px] font-medium">Position</span>
          <Select value={beforeId} onValueChange={(value) => setBeforeId(value ?? '')}>
            <SelectTrigger aria-label="Position" className={selectTriggerClass}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent className={selectContentClass}>
              {siblings.map((item, i) => (
                <SelectItem key={item.id} value={item.id} label={`${i + 1} · Before ${item.title}`}>
                  {i + 1} · Before {item.title}
                </SelectItem>
              ))}
              <SelectItem value="">{siblings.length + 1} · End of list</SelectItem>
            </SelectContent>
          </Select>
        </div>
        {error}
        <OperationButtons busy={busy} onCancel={close}>
          Move card
        </OperationButtons>
      </PanelForm>
    </Modal>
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
  const { show, submit, viewer } = useWorkspace()
  const { busy, error, run } = useOperation()
  const close = () => show(null)
  if (!can(viewer.role, `${type}.delete`)) {
    return (
      <Modal title="Permission required" onDismiss={close}>
        You cannot delete this {type}.
      </Modal>
    )
  }
  return (
    <Modal icon={Trash} title={`Delete ${type}?`} onDismiss={close}>
      <div className="flex flex-col gap-5">
        <p>
          “{title}”{type === 'card' ? ' and its discussion' : ' and all its contents'} will be
          permanently removed for everyone.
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
  const { show, cards, lists, roster } = useWorkspace()
  const [query, setQuery] = useState('')
  const results = cards.filter((card) =>
    [
      card.title,
      card.description,
      card.assigneeId && roster.members?.get(card.assigneeId)?.name,
      ...card.labels.map((label) => label.name),
      ...card.checklist.map((item) => item.text),
    ]
      .join(' ')
      .toLowerCase()
      .includes(query.trim().toLowerCase()),
  )
  return (
    <Modal icon={Search} title="Search cards" onDismiss={() => show(null)}>
      <fieldset className="flex min-w-0 flex-col gap-5" onKeyDown={navigateResults}>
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
              data-result
              type="button"
              className="flex w-full items-center gap-3 rounded-xl px-3 py-3 text-left font-medium hover:bg-soft focus-visible:-outline-offset-2 [&>span]:flex-1 [&>span]:wrap-anywhere [&>small]:max-w-1/3 [&>small]:truncate [&>small]:text-muted"
              onClick={() => show({ kind: 'card', id: card.id })}
            >
              <ListMark color={lists.find((list) => list.id === card.listId)?.color ?? 'gray'} />
              <span>
                {card.title}
                {card.assigneeId && (
                  <small className="block text-xs font-normal text-muted">
                    {roster.name(card.assigneeId)}
                  </small>
                )}
              </span>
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
        <div className="space-y-1.5">
          <span className="block text-[13px] font-medium">Completion</span>
          <Select
            value={options.done}
            onValueChange={(value) => {
              if (!value) return
              setOptions({ ...options, done: value as typeof options.done })
            }}
          >
            <SelectTrigger aria-label="Completion" className={selectTriggerClass}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent className={selectContentClass}>
              <SelectItem value="all">All cards</SelectItem>
              <SelectItem value="open">Incomplete</SelectItem>
              <SelectItem value="done">Complete</SelectItem>
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-1.5">
          <span className="block text-[13px] font-medium">Assignee</span>
          <AssigneePicker
            filter
            value={options.assigneeId}
            change={(assigneeId) => setOptions({ ...options, assigneeId })}
          />
        </div>
        <div className="space-y-1.5">
          <span className="block text-[13px] font-medium">Label</span>
          <Select
            value={options.label}
            onValueChange={(value) => setOptions({ ...options, label: value ?? '' })}
          >
            <SelectTrigger aria-label="Label" className={selectTriggerClass}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent className={selectContentClass}>
              <SelectItem value="">All labels</SelectItem>
              {labels.map((label) => (
                <SelectItem key={label} value={label}>
                  {label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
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

function Help() {
  const { show, singleKeys, setSingleKeys } = useWorkspace()
  const submit = formatForDisplay('Mod+Enter')
  const groups = [
    {
      title: 'On the board',
      rows: [
        ['Navigate lists and cards', '← ↑ ↓ →'],
        ['Jump to first or last', 'Home / End'],
        ['Jump to a list heading', 'Alt + ← →'],
        ['Move a list or card', 'Shift + arrows'],
        ['Open a card or edit a list', 'Enter'],
        ['Choose a card destination', 'M'],
        ['Search cards', formatForDisplay('Mod+K')],
        ['Switch boards', 'B'],
        ['Show this guide', '?'],
      ],
    },
    {
      title: 'Quick entry',
      rows: [
        ['Add a card', 'N'],
        ['Add and keep typing', 'Enter'],
        ['Start a new line', 'Shift + Enter'],
        ['Add and open', submit],
      ],
    },
    {
      title: 'Review and edit',
      rows: [
        ['Browse cards in this list', '← →'],
        ['Write a comment', 'C'],
        ['Reorder a checklist item', 'Alt + ↑ ↓'],
        ['Save a card or comment', submit],
        ['Leave the editor or close', 'Esc'],
      ],
    },
  ] as const

  return (
    <Modal icon={HelpIcon} title="Using OpenBoard" onDismiss={() => show(null)}>
      <div className="space-y-4">
        <p className="text-[13px] leading-5 text-muted">
          Drag a list by its heading or drag a card into place. On touchscreens, hold briefly first.
          Select a comment count to open the discussion.
        </p>
        <div className="rounded-xl bg-soft px-3 py-2.5">
          <CheckLine checked={singleKeys} onChange={(event) => setSingleKeys(event.target.checked)}>
            Single-key shortcuts
            <span className="ml-auto text-xs tracking-widest text-muted">B C M N ?</span>
          </CheckLine>
        </div>
        {groups.map(({ title, rows }) => (
          <section key={title}>
            <h3 className="mb-2 font-display text-[15px] font-semibold">{title}</h3>
            <dl className="space-y-1">
              {rows.map(([action, keys]) => (
                <div
                  key={action}
                  className="flex min-h-6 items-center justify-between gap-2 text-[13px] data-[off=true]:text-muted data-[off=true]:line-through"
                  data-off={!singleKeys && keys.length === 1}
                >
                  <dt>{action}</dt>
                  <dd className="shrink-0">
                    <kbd className="inline-block px-1.5 py-0.5">{keys}</kbd>
                  </dd>
                </div>
              ))}
            </dl>
          </section>
        ))}
        <Hint>
          While typing, arrows move the cursor. Press Esc to leave a description, comment or reply
          before browsing.
        </Hint>
      </div>
    </Modal>
  )
}
