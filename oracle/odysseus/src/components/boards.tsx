import { Link, useNavigate, useRouteContext } from '@tanstack/react-router'
import { useIsPresent } from 'motion/react'
import { useEffect, useRef, useState } from 'react'
import { twMerge } from 'tailwind-merge'
import { api, errorText } from '../client/api'
import { authClient } from '../client/auth-client'
import { navigateResults } from '../client/shortcuts'
import type { CreateBoardInput } from '../domain/commands'
import { type Board, listPalette, workflowLists } from '../domain/model'
import { can } from '../domain/permissions'
import { pickerBoards, type PickerBoard } from '../server/queries'
import { pictureUrl } from './board-design'
import { ArrowLeft, Check, ChevronRight, Plus, Users } from './icons'
import { useOperation } from './primitives'
import { Input, Button, CheckLine, Hint, PanelForm } from './ui'
import { Avatar } from './workspace-menus'

export function NewBoard({
  cancel,
  destination,
  setSwitching,
}: {
  cancel?: () => void
  destination?: string
  setSwitching?: (busy: boolean) => void
}) {
  const navigate = useNavigate()
  const { organizationId, viewer } = useRouteContext({ from: '__root__' })
  const target = destination ?? organizationId
  const { data } = authClient.useListOrganizations()
  const team = data?.find((item) => item.id === target)
  const canCreate = team?.can.createBoard ?? (!destination && can(viewer?.role, 'board.create'))
  const { run, error, busy } = useOperation()
  const [title, setTitle] = useState('')
  const [blank, setBlank] = useState(false)
  return (
    <PanelForm
      className="gap-4"
      onSubmit={(e) => {
        e.preventDefault()
        if (!canCreate || !title.trim() || !target) return
        void run(async () => {
          if (destination) setSwitching?.(true)
          try {
            const input: CreateBoardInput = { title, template: blank ? 'blank' : 'kanban' }
            const { board } = destination
              ? await api.createInOrganization(input, destination)
              : await api.create(input, target)
            await navigate({ to: '/b/$boardId', params: { boardId: board.id } })
          } finally {
            if (destination) setSwitching?.(false)
          }
        })
      }}
    >
      <label>
        Board name
        <Input
          data-focus
          required
          maxLength={100}
          placeholder="e.g. Summer campaign"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
        />
      </label>
      <div className="space-y-3 rounded-2xl bg-soft p-3">
        <CheckLine checked={!blank} onChange={() => setBlank(!blank)}>
          Start with four workflow lists
        </CheckLine>
        {blank ? (
          <p className="rounded-xl border border-dashed border-ink/20 py-3 text-center text-xs text-muted">
            Start empty and add your own lists.
          </p>
        ) : (
          <div className="grid grid-cols-2 gap-2" aria-hidden="true">
            {workflowLists.map((list) => (
              <div
                key={list.title}
                className="flex items-center gap-2 rounded-[9px] bg-white px-2.5 py-2 text-xs font-medium shadow-card"
              >
                <span
                  className="size-2 rounded-full"
                  style={{ backgroundColor: listPalette[list.color] }}
                />
                {list.title}
              </div>
            ))}
          </div>
        )}
      </div>
      <Hint>
        Everyone in <strong className="wrap-anywhere">{team?.name ?? 'this organization'}</strong>{' '}
        can find and edit the board.
      </Hint>
      {error}
      <div className="flex items-center justify-end gap-2">
        {cancel && (
          <Button
            variant="secondary"
            className="[.switcher-body_&]:bg-none"
            onClick={cancel}
            disabled={busy}
          >
            Cancel
          </Button>
        )}
        <Button type="submit" disabled={!canCreate || !title.trim() || busy}>
          <Plus size={16} /> {busy ? 'Creating…' : 'Create board'}
        </Button>
      </div>
    </PanelForm>
  )
}

// Reuse the board's visual identifier in the switcher and the share dialog.
export function BoardMark({
  board,
  className,
  organizationId,
}: {
  board: PickerBoard
  className?: string
  organizationId?: string
}) {
  return (
    <img
      src={pictureUrl(board, organizationId)}
      alt=""
      className={twMerge('h-7 w-10 shrink-0 rounded-lg object-cover', className)}
    />
  )
}

type PickerProps = { board: Board; onClose: () => void }

const pickerRow =
  'flex min-h-10 w-full shrink-0 items-center gap-2.5 rounded-xl p-2 text-left text-[13px] font-medium hover:bg-soft focus-visible:-outline-offset-2'
const pickerHeading = 'mb-1.5 px-2 text-xs font-semibold text-muted'
const pickerResults =
  'max-h-[min(45dvh,20rem)] space-y-0.5 overflow-y-auto overscroll-contain [scrollbar-width:thin]'
const pickerFooter = 'mt-2 shrink-0 border-t border-line pt-1.5'
const boardAction = twMerge(
  pickerRow,
  'rounded-b-[18px] pl-3 sm:rounded-bl-xl sm:rounded-br-[18px]',
)
const boardColumn = 'min-w-0 flex-1 sm:pt-1'

export function OrganizationPicker({
  switching,
  setSwitching,
  ...props
}: PickerProps & { switching: boolean; setSwitching: (busy: boolean) => void }) {
  const { organizationId } = useRouteContext({ from: '__root__' })
  const { data, error: loadError, refetch } = authClient.useListOrganizations()
  const [selection, setSelection] = useState<string>()
  const selected = selection ?? organizationId
  const [creating, setCreating] = useState(false)
  const [browsing, setBrowsing] = useState(false)
  const form = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (creating && !browsing)
      form.current?.querySelector<HTMLInputElement>('[data-focus]')?.focus()
  }, [creating, browsing])
  const back = useRef<HTMLButtonElement>(null)
  const current = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    if (browsing) current.current?.focus()
  }, [browsing])
  const active = selected === organizationId
  const present = useIsPresent()
  const name = data?.find((o) => o.id === selected)?.name
  return (
    <div
      inert={!present || switching}
      className="flex flex-col px-2 pt-2 pb-1 min-h-[min(14rem,45dvh)] sm:flex-row sm:gap-2 sm:px-3 sm:pb-2"
    >
      <div
        className={twMerge(
          'min-h-0 flex-col sm:flex sm:w-[39%] sm:shrink-0 sm:border-r sm:border-line sm:pt-1 sm:pr-2',
          browsing ? 'flex' : 'hidden',
        )}
      >
        <div className="min-w-0 flex-1">
          <h2 className={pickerHeading}>Organizations</h2>
          <div className={pickerResults}>
            {loadError && (
              <Button variant="text" onClick={() => void refetch()}>
                Retry
              </Button>
            )}
            {data?.map((org) => (
              <button
                type="button"
                key={org.id}
                ref={selected === org.id ? current : undefined}
                onClick={() => {
                  if (org.id !== selected) setCreating(false)
                  setSelection(org.id)
                  setBrowsing(false)
                  requestAnimationFrame(() => back.current?.focus({ preventScroll: true }))
                }}
                title={org.name}
                aria-pressed={selected === org.id}
                className={twMerge(pickerRow, org.id === selected && 'bg-white/12')}
              >
                <Avatar
                  square
                  name={org.name}
                  image={org.logo}
                  className="size-6 text-xs text-violet-800"
                />
                <span className="min-w-0 truncate">{org.name}</span>
                {selected === org.id && <ChevronRight className="ml-auto text-accent" size={14} />}
              </button>
            ))}
          </div>
        </div>
        {selected && (
          <div className={pickerFooter}>
            <Link
              to="/settings/organization"
              search={{ org: active ? undefined : selected, section: 'Members' }}
              className={twMerge(pickerRow, 'rounded-b-[18px] pl-3 sm:rounded-br-xl')}
            >
              <Users size={17} /> Members
            </Link>
          </div>
        )}
      </div>
      <div
        className={twMerge('min-h-0 min-w-0 flex-1 flex-col sm:flex', browsing ? 'hidden' : 'flex')}
      >
        <button
          type="button"
          ref={back}
          onClick={() => setBrowsing(true)}
          className="flex min-h-10 shrink-0 items-center gap-2 rounded-xl px-2 text-[13px] font-medium hover:bg-soft sm:hidden"
        >
          <ArrowLeft /> Back to organizations
        </button>
        {creating ? (
          <div ref={form} className="overflow-y-auto p-3 sm:px-1">
            <div className="mb-4 flex items-center gap-2">
              <Button
                variant="icon"
                className="-ml-1.5"
                aria-label="Back to boards"
                onClick={() => setCreating(false)}
              >
                <ArrowLeft size={17} />
              </Button>
              <h2 className="font-display text-lg font-bold tracking-tight truncate">
                New board{name && ` in ${name}`}
              </h2>
            </div>
            <NewBoard
              setSwitching={setSwitching}
              destination={active ? undefined : (selected ?? undefined)}
              cancel={() => setCreating(false)}
            />
          </div>
        ) : active && organizationId ? (
          <BoardPicker
            {...props}
            organizationId={organizationId}
            create={() => setCreating(true)}
          />
        ) : (
          selected && (
            <OtherBoards
              key={selected}
              id={selected}
              create={() => setCreating(true)}
              setSwitching={setSwitching}
            />
          )
        )}
      </div>
    </div>
  )
}

function OtherBoards({
  id,
  create,
  setSwitching,
}: {
  id: string
  create: () => void
  setSwitching: (busy: boolean) => void
}) {
  const { busy, error, run } = useOperation()
  const [items, setItems] = useState<PickerBoard[] | null>()
  const [failed, setFailed] = useState(false)
  const [attempt, setAttempt] = useState(0)

  const navigate = useNavigate()

  function activate(boardId: string) {
    setSwitching(true)
    void run(async () => {
      const result = await authClient.organization.setActive({ organizationId: id })
      if (result.error) {
        setItems(undefined)
        setAttempt((attempt) => attempt + 1)
        throw new Error('Couldn’t switch organizations. Check your membership.')
      }
      await navigate({ to: '/b/$boardId', params: { boardId } })
    }).finally(() => setSwitching(false))
  }

  useEffect(() => {
    let current = true
    if (attempt) setFailed(false)
    pickerBoards({ data: id })
      .then((rows) => {
        if (current) setItems(rows)
      })
      .catch(() => {
        if (current) setFailed(true)
      })
    return () => {
      current = false
    }
  }, [id, attempt])
  return (
    <fieldset
      disabled={busy}
      onKeyDown={navigateResults}
      className="flex min-h-0 min-w-0 flex-auto flex-col sm:flex"
    >
      <div className={boardColumn}>
        <h2 className={twMerge(pickerHeading, 'hidden sm:block')}>Boards</h2>
        <div className={pickerResults}>
          {items === null ? (
            <p role="alert" className="p-3 text-sm text-danger">
              You no longer have access to this organization. Check your membership.
            </p>
          ) : failed ? (
            <Button variant="text" onClick={() => setAttempt(attempt + 1)}>
              Retry loading boards
            </Button>
          ) : items?.length ? (
            items.map((b) => (
              <button
                data-result
                type="button"
                key={b.id}
                title={b.title}
                className={pickerRow}
                onClick={() => activate(b.id)}
              >
                <BoardMark board={b} organizationId={id} className="h-6 w-8 rounded-[7px]" />
                <span className="truncate">{b.title}</span>
              </button>
            ))
          ) : (
            <p role="status" className="p-3 text-muted text-[13px]">
              {items ? 'No boards found.' : 'Loading boards…'}
            </p>
          )}
        </div>
        {items && error && <div className="p-3">{error}</div>}
      </div>
      {items && <CreateBoardAction create={create} />}
    </fieldset>
  )
}

function CreateBoardAction({ create }: { create: () => void }) {
  return (
    <div className={pickerFooter}>
      <button type="button" className={boardAction} onClick={create}>
        <Plus size={17} />
        Create board
      </button>
    </div>
  )
}

function BoardPicker({
  create,
  organizationId,
  board,
  onClose,
}: PickerProps & { create: () => void; organizationId: string }) {
  const present = useIsPresent()
  const [boards, setBoards] = useState<Board[] | undefined>()
  const [error, setError] = useState('')
  const [attempt, setAttempt] = useState(0)
  const container = useRef<HTMLFieldSetElement>(null)

  useEffect(() => {
    let active = true
    if (attempt) setError('')
    api
      .boards(organizationId)
      .then((list) => {
        if (active) setBoards(list)
      })
      .catch((error) => {
        if (active) setError(errorText(error))
      })
    return () => {
      active = false
    }
  }, [attempt, organizationId])

  useEffect(() => {
    if (!present) return
    const focus = '[aria-current="page"]'
    container.current?.querySelector<HTMLElement>(focus)?.focus({ preventScroll: true })
  }, [present])

  const entries = [board, ...(boards ?? []).filter((item) => item.id !== board.id)]

  return (
    <fieldset
      ref={container}
      inert={!present}
      aria-hidden={!present}
      onKeyDown={navigateResults}
      className="flex min-h-0 min-w-0 flex-auto flex-col sm:flex"
    >
      <div className={boardColumn}>
        <h2 className={twMerge(pickerHeading, 'hidden sm:block')}>Boards</h2>
        <div className={pickerResults}>
          {entries.map((entry) => (
            <Link
              data-result
              key={entry.id}
              title={entry.title}
              to="/b/$boardId"
              params={{ boardId: entry.id }}
              aria-current={entry.id === board.id ? 'page' : undefined}
              className={pickerRow}
              onClick={onClose}
            >
              <BoardMark board={entry} className="h-6 w-8 rounded-[7px]" />
              <span className="min-w-0 flex-1 truncate">{entry.title}</span>
              {entry.id === board.id && <Check className="text-accent" size={14} />}
            </Link>
          ))}
          {error ? (
            <p className="px-3 py-2 text-[13px] text-danger" role="alert">
              {error}{' '}
              <Button variant="text" onClick={() => setAttempt(attempt + 1)}>
                Retry
              </Button>
            </p>
          ) : !boards ? (
            <p className="px-3 py-2 text-[13px] text-muted" role="status">
              Loading boards…
            </p>
          ) : null}
        </div>
      </div>
      <CreateBoardAction create={create} />
    </fieldset>
  )
}
