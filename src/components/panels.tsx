import { formatForDisplay } from '@tanstack/react-hotkeys'
import { Link, useRouteContext } from '@tanstack/react-router'
import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import { authClient } from '../client/auth-client'
import { navigateResults } from '../client/shortcuts'
import { noFilter, type Panel, useWorkspace } from '../client/workspace'
import type { BoardList, Card } from '../domain/model'
import { AssigneePicker } from './assignee-picker'
import { BoardMark } from './boards'
import {
  Check,
  Copy,
  Edit,
  Filter,
  HelpIcon,
  LinkIcon,
  ListPlus,
  ListTodo,
  Lock,
  MoveHorizontal,
  Search,
  ShareIcon,
  Trash,
  Users,
} from './icons'
import { ListAppearance } from './list-menu'
import NewCard from './new-card'
import { canManage } from './organization-entry'
import { ListMark, Modal, OperationButtons, useOperation } from './primitives'
import { Button, buttonStyle, CheckLine, Hint, PanelForm } from './ui'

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
    case 'search':
      return <FindCard />
    case 'filter':
      return <Filters />
    case 'help':
      return <Help />
    case 'share':
      return <Share />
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
        <div className="space-y-1.5">
          <span className="block text-[13px] font-medium">Assignee</span>
          <AssigneePicker
            filter
            value={options.assigneeId}
            change={(assigneeId) => setOptions({ ...options, assigneeId })}
          />
        </div>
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
  const { board, show, viewer } = useWorkspace()
  const { organizationId } = useRouteContext({ from: '__root__' })
  const { data } = authClient.useListOrganizations()
  const team = data?.find((org) => org.id === organizationId)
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
        <div className="flex items-center gap-3 rounded-2xl bg-soft p-3">
          <BoardMark board={board} className="h-14 w-20 rounded-xl shadow-card" />
          <div className="min-w-0">
            <h3 className="text-base font-bold tracking-tight wrap-anywhere">{board.title}</h3>
            <div className="mt-0.5 flex items-center gap-1.5 text-[13px] text-muted">
              <Lock size={14} />
              <span className="truncate">{team?.name ?? 'Organization'} members only</span>
            </div>
          </div>
        </div>
        <div>
          <div className="mb-2 flex items-center justify-between gap-2">
            <span className="text-[13px] font-semibold">Members of this organization</span>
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
        {organizationId && (
          <div className="space-y-3 border-t border-line pt-4">
            <p className="text-[13px] leading-relaxed text-muted">
              The link doesn’t grant access. Joining this organization gives someone access to all
              its boards.
            </p>
            <div className="flex flex-wrap items-center gap-3">
              <Link
                to="/organizations/$organizationId/settings"
                params={{ organizationId }}
                search={{ section: 'Members' }}
                className={buttonStyle('secondary', 'rounded-full')}
              >
                <Users /> Members
              </Link>
              {canManage(viewer.role) && (
                <Link
                  to="/organizations/$organizationId/settings"
                  params={{ organizationId }}
                  search={{ section: 'Invitations' }}
                  className={buttonStyle('text')}
                >
                  Invite people
                </Link>
              )}
            </div>
          </div>
        )}
      </div>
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
