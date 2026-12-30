import { createFileRoute, Link, useHydrated } from '@tanstack/react-router'
import { Popover, PopoverContent, PopoverTrigger } from '@ui-sdk/react/popover'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectItemIndicator,
  SelectTrigger,
  SelectValue,
} from '@ui-sdk/react/select'
import { useLayoutEffect, useRef, useState } from 'react'
import { boardSurface, pictureUrl } from '../components/board-design'
import { BoardMark, NewBoard } from '../components/boards'
import {
  Check,
  ChevronDown,
  Copy,
  HelpIcon,
  ListTodo,
  MoreHorizontal,
  Plus,
  PlusSquare,
  Search,
  SettingsIcon,
} from '../components/icons'
import { InvitationInbox } from '../components/invitations'
import { LandingPage } from '../components/landing-page'
import { Modal } from '../components/primitives'
import { Button } from '../components/ui'
import { useNavigationSlots } from '../components/workspace-layout'
import { listPalette } from '../domain/model'
import { boardDirectory } from '../server/queries'

export const Route = createFileRoute('/')({
  head: ({ loaderData }) => ({
    meta: loaderData
      ? [{ title: 'Home · OpenBoard' }]
      : [
          { title: 'OpenBoard · A shared Kanban board for your team' },
          {
            name: 'description',
            content:
              'Plan projects on a live Kanban board. Share work with your team, invite guests, and publish a view-only link.',
          },
        ],
  }),
  loader: ({ context }) => (context.viewer ? boardDirectory() : null),
  component: Home,
})

type GalleryBoard = Awaited<ReturnType<typeof boardDirectory>>[number]

function Home() {
  const boards = Route.useLoaderData()
  return boards ? <WorkspaceHome boards={boards} /> : <LandingPage />
}

function WorkspaceHome({ boards }: { boards: GalleryBoard[] }) {
  const hydrated = useHydrated()
  const [search, setSearch] = useState('')
  const [sort, setSort] = useState('recent')
  const [panel, setPanel] = useState<'create' | 'help' | null>(null)
  const { homeTools, home } = useNavigationSlots()
  useLayoutEffect(() => {
    home.current = () => {
      setSearch('')
      setSort('recent')
      window.scrollTo(0, 0)
    }
    return () => {
      home.current = null
    }
  }, [home])
  const input = useRef<HTMLInputElement>(null)
  const visible = boards.filter((board) =>
    board.title.toLowerCase().includes(search.trim().toLowerCase()),
  )
  if (sort === 'name') visible.sort((a, b) => a.title.localeCompare(b.title, 'en'))
  useLayoutEffect(() => {
    homeTools.current = {
      search: () => input.current?.focus(),
      create: () => setPanel('create'),
      help: () => setPanel('help'),
    }
    return () => {
      homeTools.current = null
    }
  }, [homeTools])
  return (
    <div className="font-account">
      <main className="mx-auto max-w-[1240px] px-4 pt-6 pb-14 sm:px-8 md:px-20 md:pt-12">
        <InvitationInbox />
        <div className="mb-5 flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
          <div className="flex items-center gap-4">
            <h1 className="flex items-center gap-3 text-[30px] font-[670] tracking-[-0.03em] [font-stretch:105%]">
              Boards{' '}
              <span className="rounded-lg bg-ink/[0.07] px-2 py-0.5 text-sm font-semibold tracking-normal text-muted">
                {boards.length}
              </span>
            </h1>
            <Link
              to="/work"
              className="flex items-center gap-1.5 rounded-full bg-white px-3 py-2 text-[13px] font-semibold shadow-card hover:text-accent"
            >
              <ListTodo size={16} /> My work
            </Link>
          </div>
          <div className="flex flex-1 basis-full flex-wrap items-center gap-2 sm:basis-auto sm:flex-none">
            <label className="relative min-w-0 flex-1 sm:flex-none">
              <Search className="absolute top-1/2 -translate-y-1/2 left-3.5 text-muted" />
              <input
                ref={input}
                disabled={!hydrated}
                type="search"
                className="min-h-9 w-full py-1.5 pointer-coarse:min-h-10 rounded-full border-ink/10 pl-10 shadow-card sm:w-48 lg:w-60"
                aria-label="Search boards"
                placeholder="Search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </label>
            <Select value={sort} onValueChange={(value) => value && setSort(value)}>
              <SelectTrigger
                aria-label="Sort boards"
                className="flex min-h-9 items-center gap-1.5 rounded-full border border-ink/10 bg-white py-1.5 pr-3.5 pl-4 text-sm font-medium text-ink shadow-card"
              >
                <SelectValue />
                <ChevronDown size={15} className="text-muted" />
              </SelectTrigger>
              <SelectContent
                align="end"
                sideOffset={6}
                collisionPadding={8}
                className="z-30 max-h-(--available-height) w-40 overflow-y-auto rounded-2xl border border-line bg-white p-1.5 font-account shadow-panel"
              >
                <SelectItem
                  value="recent"
                  label="Last updated"
                  className="flex min-h-10 cursor-pointer items-center justify-between rounded-xl px-2.5 text-[13px] font-medium data-highlighted:bg-accent/10 data-highlighted:text-accent"
                >
                  Last updated
                  <SelectItemIndicator className="text-accent">
                    <Check size={16} />
                  </SelectItemIndicator>
                </SelectItem>
                <SelectItem
                  value="name"
                  label="Name (A–Z)"
                  className="flex min-h-10 cursor-pointer items-center justify-between rounded-xl px-2.5 text-[13px] font-medium data-highlighted:bg-accent/10 data-highlighted:text-accent"
                >
                  Name (A–Z)
                  <SelectItemIndicator className="text-accent">
                    <Check size={16} />
                  </SelectItemIndicator>
                </SelectItem>
              </SelectContent>
            </Select>
            <Button
              disabled={!hydrated}
              className="h-9 pointer-coarse:h-10 rounded-full px-3.5 shadow-float"
              onClick={() => setPanel('create')}
            >
              <Plus /> Create board
            </Button>
          </div>
        </div>
        <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {visible.map((board) => (
            <BoardTile key={board.id} board={board} />
          ))}
          {visible.length === 0 && search.trim() ? (
            <div className="col-span-full py-14 text-center text-muted">
              <p>No boards match your search.</p>
              <Button className="mt-3" variant="text" onClick={() => setSearch('')}>
                Clear search
              </Button>
            </div>
          ) : (
            boards.length === 0 && (
              <button
                type="button"
                onClick={() => setPanel('create')}
                className="col-span-full flex min-h-44 flex-col items-center justify-center gap-3 rounded-[20px] border border-dashed border-ink/25 bg-white/35 font-medium text-muted hover:border-accent hover:bg-white/70 hover:text-accent"
              >
                <span className="grid size-10 place-items-center rounded-full bg-white shadow-card">
                  <Plus size={20} />
                </span>
                Create your first board
              </button>
            )
          )}
        </div>
      </main>
      {panel && (
        <Modal
          title={{ create: 'Create board', help: 'Workspace help' }[panel]}
          icon={panel === 'create' ? PlusSquare : HelpIcon}
          onDismiss={() => setPanel(null)}
        >
          {panel === 'create' && <NewBoard cancel={() => setPanel(null)} />}
          {panel === 'help' && (
            <div className="space-y-4 leading-relaxed">
              <p>
                Members can find and edit boards in the selected organization. To invite someone,
                select Members, then Invite people. Only owners and admins can send invitations.
              </p>
              <p>
                Select My work to find your assigned cards across boards. Open a card and choose an
                assignee to hand it to a teammate.
              </p>
            </div>
          )}
        </Modal>
      )}
    </div>
  )
}

function BoardTile({ board }: { board: GalleryBoard }) {
  const total = board.lists.reduce((sum, list) => sum + list.total, 0)
  return (
    <article className="relative min-w-0">
      <Link
        to="/b/$boardId"
        params={{ boardId: board.id }}
        className="group block min-w-0 rounded-[20px] border border-ink/10 bg-white p-2 shadow-card hover:shadow-float motion-safe:transition motion-safe:hover:-translate-y-0.5"
      >
        <div
          aria-hidden="true"
          className="flex aspect-[2] justify-center gap-2 overflow-hidden rounded-[13px] px-4 pt-6 ring-1 ring-ink/5"
          style={boardSurface(board.pattern, board.tone, pictureUrl(board))}
        >
          {board.lists.slice(0, 4).map((list) => (
            <div key={list.id} className="w-1/3 min-w-0 space-y-1.5">
              <div
                style={{ backgroundColor: listPalette[list.color] }}
                className="size-2 shrink-0 rounded-full"
              />
              {[1, 2, 3, 4].slice(0, list.total).map((slot) => (
                <div key={slot} className="space-y-1 rounded-[5px] bg-white p-2 shadow-card">
                  <div className="h-1 rounded-full bg-stone-300" />
                  <div className="h-1 w-2/3 rounded-full bg-stone-200" />
                </div>
              ))}
              {!list.total && (
                <div className="grid h-7 place-items-center rounded-md border border-dashed border-ink/20 text-ink/50">
                  <Plus size={12} />
                </div>
              )}
            </div>
          ))}
        </div>
        <div className="flex items-center gap-3 pl-2.5 pr-11 pt-4 pb-2.5">
          <BoardMark board={board} className="size-9 rounded-[10px]" />
          <div className="min-w-0 flex-1">
            <h2 className="truncate text-base font-semibold tracking-tight">{board.title}</h2>
            <p className="text-[13px] text-muted">
              {total} {total === 1 ? 'card' : 'cards'} · Updated{' '}
              {new Date(board.updatedAt).toLocaleDateString('en-US', {
                month: 'short',
                day: 'numeric',
                timeZone: 'UTC',
              })}
            </p>
          </div>
        </div>
      </Link>
      <BoardActions board={board} />
    </article>
  )
}

function BoardActions({ board }: { board: GalleryBoard }) {
  const [state, setState] = useState<'idle' | 'copied' | 'manual'>('idle')
  const row =
    'flex items-center gap-2.5 text-[13px] font-medium rounded-[10px] w-full px-2.5 py-2 hover:bg-soft focus-visible:bg-soft pointer-coarse:min-h-10'
  const path = `/b/${board.id}`
  return (
    <Popover onOpenChange={() => setState('idle')}>
      <PopoverTrigger
        aria-label={`Actions for ${board.title}`}
        className="absolute bottom-5 right-3 grid size-9 place-items-center rounded-full bg-soft text-muted hover:bg-ink/10 hover:text-ink aria-expanded:bg-ink aria-expanded:text-white"
      >
        <MoreHorizontal size={18} />
      </PopoverTrigger>
      <PopoverContent
        align="end"
        sideOffset={5}
        collisionPadding={10}
        aria-label="Board actions"
        className="popup-surface z-40 w-48 rounded-2xl border border-line bg-white p-1.5 shadow-panel font-account"
      >
        <Link className={row} to="/b/$boardId/settings" params={{ boardId: board.id }}>
          <SettingsIcon />
          Board settings
        </Link>
        <button
          type="button"
          className={row}
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(new URL(path, location.origin).href)
              setState('copied')
            } catch {
              setState('manual')
            }
          }}
        >
          {state === 'copied' ? <Check /> : <Copy />}
          <span aria-live="polite">{state === 'copied' ? 'Link copied' : 'Copy link'}</span>
        </button>
        {state === 'manual' && (
          <input
            aria-label="Board link"
            readOnly
            value={new URL(path, location.origin).href}
            onFocus={(e) => e.currentTarget.select()}
          />
        )}
      </PopoverContent>
    </Popover>
  )
}
