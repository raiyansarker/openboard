import { Link, useRouteContext } from '@tanstack/react-router'
import { PopoverClose, PopoverContent, PopoverTitle } from '@ui-sdk/react/popover'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectItemIndicator,
  SelectTrigger,
} from '@ui-sdk/react/select'
import { useEffect, useRef, useState } from 'react'
import { api } from '../client/api'
import {
  deliveryLabel,
  deliveryPollDelays,
  type Guest,
  type GuestChange,
  type GuestDirectory,
} from '../domain/guests'
import { authClient } from '../client/auth-client'
import { useWorkspace } from '../client/workspace'
import { can } from '../domain/permissions'
import { BoardMark } from './boards'
import { Check, ChevronDown, Close, Edit, Eye, Globe, LinkIcon, Plus, UserIcon } from './icons'
import { useOperation } from './primitives'
import { Button } from './ui'
import { Avatar } from './workspace-menus'

const roles = [
  { label: 'Viewer', description: 'Can view this board', Icon: Eye },
  { label: 'Editor', description: 'Can edit lists and cards', Icon: Edit },
] as const
type Role = (typeof roles)[number]['label']

function GuestRole({
  label,
  role,
  change,
  disabled,
}: {
  label: string
  role: Role
  change: (role: Role) => void
  disabled: boolean
}) {
  return (
    <Select
      disabled={disabled}
      value={role}
      onValueChange={(value) => {
        if (value === 'Viewer' || value === 'Editor') change(value)
      }}
    >
      <SelectTrigger
        aria-label={label}
        className="flex min-h-8 shrink-0 items-center gap-1 rounded-full px-2 text-[13px] font-medium text-ink hover:bg-ink/5 aria-expanded:bg-ink/5 pointer-coarse:min-h-9"
      >
        {role}
        <ChevronDown size={13} className="text-muted" />
      </SelectTrigger>
      <SelectContent
        align="end"
        collisionPadding={10}
        sideOffset={5}
        className="z-50 w-56 max-h-(--available-height) overflow-auto rounded-2xl border border-line bg-white p-1.5 font-account shadow-panel"
      >
        {roles.map(({ label, description, Icon }) => (
          <SelectItem
            key={label}
            value={label}
            label={label}
            className="flex cursor-pointer items-center gap-2.5 rounded-xl p-2.5 data-highlighted:bg-soft"
          >
            <Icon className="text-muted" />
            <span>
              <span className="block text-[13px] font-semibold">{label}</span>
              <span className="block text-xs text-muted">{description}</span>
            </span>
            <SelectItemIndicator className="ml-auto text-accent">
              <Check />
            </SelectItemIndicator>
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
}

export function ShareContent() {
  const { board, viewer, submit } = useWorkspace()
  const { organizationId } = useRouteContext({ from: '__root__' })
  const { data } = authClient.useListOrganizations()
  const team = data?.find((item) => item.id === organizationId)
  const { busy, error, run } = useOperation()
  const published = !!board.publicId
  const manage = can(viewer.role, 'board.publish')
  return (
    <PopoverContent
      aria-label="Share board"
      side="bottom"
      align="end"
      sideOffset={10}
      collisionPadding={10}
      className="popup-surface z-40 w-[min(26rem,calc(100vw-1.25rem))] max-h-(--available-height) overflow-y-auto overscroll-contain rounded-[22px] border border-ink/10 bg-white font-account text-sm shadow-panel"
    >
      <div className="flex items-center gap-3 px-4 pt-4 sm:px-5">
        <BoardMark board={board} className="h-10 w-14 rounded-[10px] ring-1 ring-ink/10" />
        <div className="min-w-0 flex-1">
          <PopoverTitle className="text-lg font-semibold tracking-tight">Share board</PopoverTitle>
          <p className="truncate text-[13px] text-muted" title={board.title}>
            {board.title}
          </p>
        </div>
        <PopoverClose
          aria-label="Close sharing"
          className="grid size-8 place-items-center rounded-full text-muted hover:bg-soft hover:text-ink"
        >
          <Close size={18} />
        </PopoverClose>
      </div>
      <div className="space-y-4 p-4 sm:space-y-5 sm:p-5">
        {can(viewer.role, 'board.guests') && <GuestManager key={board.id} boardId={board.id} />}
        <section className="space-y-3">
          <h3 className="text-[13px] font-semibold">Organization access</h3>
          <div className="flex items-center gap-2.5">
            <Avatar
              square
              name={team?.name ?? 'Organization'}
              image={team?.logo}
              className="size-9 rounded-[11px]"
            />
            <div className="min-w-0 flex-1">
              <p className="truncate font-semibold" title={team?.name}>
                {team?.name ?? 'Organization'}
              </p>
              <p className="text-xs text-muted">All members · All boards</p>
            </div>
            <span className="shrink-0 text-[13px] font-medium text-muted">Can edit</span>
          </div>
          {organizationId && (
            <div className="flex flex-wrap gap-x-4 gap-y-1 pl-[46px] text-xs font-medium text-accent">
              <Link
                to="/settings/organization"
                search={{ section: 'Members' }}
                className="hover:underline"
              >
                Members
              </Link>
              {can(viewer.role, 'invitation.create') && (
                <Link
                  to="/settings/organization"
                  search={{ section: 'Invitations' }}
                  className="hover:underline"
                >
                  Invite people to team
                </Link>
              )}
            </div>
          )}
        </section>
        <div className="flex items-center gap-2.5 border-t border-line pt-4">
          <span
            className={`grid size-9 shrink-0 place-items-center rounded-full ${published ? 'bg-violet-100 text-accent' : 'bg-soft text-muted'}`}
          >
            <Globe size={19} />
          </span>
          <div className="min-w-0 flex-1">
            <p className="font-semibold">Public viewing</p>
            <p className="text-xs text-muted" id="public-description">
              {published ? 'Anyone with the link · View only' : 'Members and invited guests'}
            </p>
          </div>
          <button
            type="button"
            role="switch"
            aria-label="Public viewing"
            aria-describedby="public-description public-scope"
            aria-checked={published}
            disabled={!manage || busy}
            onClick={() =>
              run(async () => {
                await submit({ type: 'board.publish', enabled: !published })
              })
            }
            className="flex h-6 w-10 shrink-0 items-center rounded-full bg-ink/20 p-[3px] disabled:cursor-not-allowed disabled:opacity-60 aria-checked:bg-accent"
          >
            <span
              className={`size-[18px] rounded-full bg-white shadow-sm motion-safe:transition-transform ${published ? 'translate-x-4' : ''}`}
            />
          </button>
        </div>
        <p className="-mt-2 pl-[46px] text-xs text-muted" id="public-scope">
          Public links show cards, comments and photos without sign-in.
          {!manage && ' Only owners and admins can change access.'}
        </p>
        {published && (
          <a
            className="ml-[46px] inline-flex items-center gap-1.5 text-[13px] font-medium text-accent hover:underline"
            href={`/public/${board.publicId}`}
            target="_blank"
            rel="noreferrer"
          >
            <Eye size={15} /> Preview public board
          </a>
        )}
        {error}
      </div>
      <ShareFooter
        key={board.publicId ?? board.id}
        path={published ? `/public/${board.publicId}` : `/b/${board.id}`}
        busy={busy}
        published={published}
      />
    </PopoverContent>
  )
}

function ShareFooter({
  path,
  busy,
  published,
}: {
  path: string
  busy: boolean
  published: boolean
}) {
  const [feedback, setFeedback] = useState<'copied' | 'failed'>()
  useEffect(() => {
    if (feedback !== 'copied') return
    const timer = setTimeout(() => setFeedback(undefined), 2500)
    return () => clearTimeout(timer)
  }, [feedback])

  async function copy() {
    try {
      await navigator.clipboard.writeText(new URL(path, window.location.origin).href)
      setFeedback('copied')
    } catch {
      setFeedback('failed')
    }
  }

  return (
    <div className="flex items-center justify-between gap-3 border-t border-line bg-soft/70 px-4 py-3 sm:px-5">
      <div className="text-xs leading-[1.45] text-muted">
        <p>
          <strong className="font-semibold text-ink">
            {published ? 'Public link' : 'Organization link'}
          </strong>
        </p>
        <p>{published ? 'Anyone can view' : 'Sign-in required'}</p>
        <p role="status" className={feedback === 'failed' ? 'mt-1 text-danger' : 'sr-only'}>
          {feedback === 'failed'
            ? 'Couldn’t copy. Allow clipboard access and try again.'
            : feedback === 'copied'
              ? 'Board link copied'
              : ''}
        </p>
      </div>
      <Button
        className="h-9 min-w-28 rounded-full px-3.5 shadow-card hover:shadow-float"
        disabled={busy}
        onClick={copy}
      >
        {feedback === 'copied' ? (
          <>
            <Check /> Copied
          </>
        ) : (
          <>
            <LinkIcon /> Copy link
          </>
        )}
      </Button>
    </div>
  )
}

function GuestManager({ boardId }: { boardId: string }) {
  const [directory, setDirectory] = useState<GuestDirectory>()
  const [failed, setFailed] = useState(false)
  const [reload, setReload] = useState(0)
  const [email, setEmail] = useState('')
  const [role, setRole] = useState<Role>('Viewer')
  const [notice, setNotice] = useState('')
  const { busy, error, run, clearError } = useOperation()
  const field = useRef<HTMLInputElement>(null)
  const address = email.trim().toLowerCase()
  const duplicate = directory?.guests.some((guest) => guest.email === address)

  useEffect(() => {
    let current = true
    let timer: ReturnType<typeof setTimeout>
    if (reload) setFailed(false)
    async function load(attempt = 0) {
      try {
        const data = await api.guests(boardId)
        if (!current) return
        setDirectory(data)
        setFailed(false)
        const delay = deliveryPollDelays[attempt]
        if (delay && data.guests.some((guest) => guest.delivery === 'queued' && !guest.accepted))
          timer = setTimeout(() => void load(attempt + 1), delay)
      } catch {
        if (current) {
          setDirectory(undefined)
          setFailed(true)
        }
      }
    }
    void load()
    return () => {
      current = false
      clearTimeout(timer)
    }
  }, [boardId, reload])
  function change(input: GuestChange) {
    setNotice('')
    void run(async () => {
      const { mail } = await api.manageGuest(boardId, input)
      if (input.type === 'invite') {
        setEmail('')
        setRole('Viewer')
        field.current?.focus()
      }
      if (input.type === 'revoke') setNotice('Guest access removed.')
      else if (input.type === 'role') setNotice('Guest role updated.')
      else if (mail === 'limited')
        setNotice('Email limit reached. Copy the guest link or try again later.')
      else if (mail === 'failed') setNotice('Couldn’t send email. Copy the guest link instead.')
      else if (mail === 'disabled')
        setNotice('Invitation created. Copy the guest link to share it.')
      else setNotice(input.type === 'resend' ? 'Resend requested.' : 'Invitation created.')
      setReload((n) => n + 1)
    })
  }
  return (
    <section>
      <h3 className="mb-2 text-[13px] font-semibold">Board guests</h3>
      <form
        onSubmit={(event) => {
          event.preventDefault()
          if (!address || duplicate || !directory) return
          change({ type: 'invite', email: address, role: role === 'Viewer' ? 'viewer' : 'editor' })
        }}
        className="flex h-10 items-center gap-1 rounded-full border border-ink/10 bg-white p-[3px] shadow-card transition-shadow hover:border-ink/25 focus-within:border-accent/60 focus-within:ring-3 focus-within:ring-accent/10"
      >
        <UserIcon className="ml-2 hidden text-muted min-[370px]:block" />
        <input
          ref={field}
          type="email"
          required
          maxLength={254}
          value={email}
          readOnly={busy}
          onChange={(event) => {
            setEmail(event.target.value)
            clearError()
            setNotice('')
          }}
          aria-label="Guest email"
          placeholder="Add by email"
          autoComplete="off"
          className="h-8 min-h-0 flex-1 rounded-full border-0 bg-transparent px-2 py-1 focus:ring-0"
        />
        <GuestRole role={role} label="New guest role" change={setRole} disabled={busy} />
        <Button
          type="submit"
          aria-label="Add guest"
          title="Invite guest"
          disabled={!address || duplicate || busy || !directory}
          className="size-8 min-h-0 rounded-full p-0 pointer-coarse:min-h-8"
        >
          <Plus size={18} />
        </Button>
      </form>
      {failed ? (
        <Button variant="text" onClick={() => setReload((n) => n + 1)}>
          Couldn’t load guests. Retry
        </Button>
      ) : (
        <p className="mt-2 text-xs leading-4 text-muted">
          Guests get access to this board only.{' '}
          {directory?.mailEnabled
            ? 'We’ll email an invitation.'
            : 'Share the invitation link after adding a guest.'}
        </p>
      )}
      {duplicate && (
        <p role="status" className="mt-2 text-xs text-danger">
          This email is already on the list.
        </p>
      )}
      {error}
      {notice && (
        <p role="status" className="mt-2 text-xs text-accent">
          {notice}
        </p>
      )}
      {directory && directory.guests.length > 0 && (
        <ul
          aria-label="Board guests"
          className="mt-2 max-h-48 divide-y divide-line overflow-y-auto"
        >
          {directory.guests.map((guest) => (
            <GuestRow
              key={guest.id}
              guest={guest}
              change={change}
              busy={busy}
              mailEnabled={directory.mailEnabled}
            />
          ))}
        </ul>
      )}
    </section>
  )
}

function GuestRow({
  guest,
  change,
  busy,
  mailEnabled,
}: {
  guest: Guest
  change: (input: GuestChange) => void
  busy: boolean
  mailEnabled: boolean
}) {
  const [copied, setCopied] = useState<'copied' | 'manual'>()
  const [remove, setRemove] = useState(false)
  const url = new URL(`/shared/${guest.id}`, window.location.origin).href
  const status = guest.accepted
    ? 'Accepted'
    : guest.delivery
      ? deliveryLabel[guest.delivery]
      : 'Pending'
  useEffect(() => {
    if (copied !== 'copied') return
    const timer = setTimeout(() => setCopied(undefined), 2000)
    return () => clearTimeout(timer)
  }, [copied])
  return (
    <li className="space-y-1 py-2">
      <div className="flex items-center gap-1">
        <Avatar
          name={guest.email.toUpperCase()}
          className="mr-1 size-7 bg-violet-100 text-xs text-accent"
        />
        <div className="min-w-0 flex-1">
          <p className="truncate text-[13px] font-medium" title={guest.email}>
            {guest.email}
          </p>
          <p className="text-xs text-muted" aria-live="polite">
            {status}
            {!guest.accepted && <> · Expires {new Date(guest.expiresAt).toLocaleDateString()}</>}
          </p>
        </div>
        <GuestRole
          label={`Role for ${guest.email}`}
          disabled={busy}
          role={guest.role === 'editor' ? 'Editor' : 'Viewer'}
          change={(role) =>
            change({ type: 'role', id: guest.id, role: role === 'Editor' ? 'editor' : 'viewer' })
          }
        />
        <Button
          variant="danger"
          aria-label={`Remove ${guest.email}`}
          disabled={busy}
          onClick={() => setRemove(true)}
        >
          <Close size={14} />
        </Button>
      </div>
      {remove ? (
        <div className="flex flex-wrap items-center gap-2 text-xs">
          {guest.accepted ? 'Remove access?' : 'Revoke invitation?'}
          <Button
            disabled={busy}
            variant="destructive"
            onClick={() => change({ type: 'revoke', id: guest.id })}
          >
            Remove
          </Button>
          <Button disabled={busy} variant="text" onClick={() => setRemove(false)}>
            Keep
          </Button>
        </div>
      ) : (
        <div className="ml-9 flex flex-wrap items-center gap-x-4">
          <Button
            variant="text"
            className="min-h-6 text-xs"
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(url)
                setCopied('copied')
              } catch {
                setCopied('manual')
              }
            }}
          >
            {copied === 'copied' ? 'Copied' : 'Copy guest link'}
          </Button>
          {mailEnabled && !guest.accepted && (
            <Button
              variant="text"
              className="min-h-6 text-xs"
              disabled={busy || guest.delivery === 'queued'}
              onClick={() => change({ type: 'resend', id: guest.id })}
            >
              Resend email
            </Button>
          )}
        </div>
      )}
      {copied === 'manual' && (
        <input
          aria-label="Guest invitation link"
          readOnly
          value={url}
          onFocus={(e) => e.currentTarget.select()}
        />
      )}
    </li>
  )
}
