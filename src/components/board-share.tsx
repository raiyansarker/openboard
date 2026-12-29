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
type Guest = { email: string; role: Role }

function GuestRole({
  label,
  role,
  change,
}: {
  label: string
  role: Role
  change: (role: Role) => void
}) {
  return (
    <Select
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

// Individual guest invitations remain local previews.
export function ShareContent() {
  const { board, viewer, submit } = useWorkspace()
  const { organizationId } = useRouteContext({ from: '__root__' })
  const { data } = authClient.useListOrganizations()
  const team = data?.find((item) => item.id === organizationId)
  const [guests, setGuests] = useState<Guest[]>([])
  const [email, setEmail] = useState('')
  const [role, setRole] = useState<Role>('Viewer')
  const { busy, error, run } = useOperation()
  const published = !!board.publicId
  const manage = can(viewer.role, 'board.publish')
  const address = email.trim().toLowerCase()
  const duplicate = guests.some((guest) => guest.email === address)
  const field = useRef<HTMLInputElement>(null)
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
        <section>
          <h3 className="mb-2 text-[13px] font-semibold">Board guests</h3>
          <form
            onSubmit={(event) => {
              event.preventDefault()
              if (!address || duplicate) return
              setGuests((previous) => [...previous, { email: address, role }])
              setEmail('')
              setRole('Viewer')
              field.current?.focus()
            }}
            className="flex h-10 items-center gap-1 rounded-full border border-ink/10 bg-white p-[3px] shadow-card transition-shadow hover:border-ink/25 focus-within:border-accent/60 focus-within:ring-3 focus-within:ring-accent/10"
          >
            <UserIcon className="ml-2 hidden text-muted min-[370px]:block" />
            <input
              ref={field}
              type="email"
              required
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              aria-label="Guest email"
              placeholder="Add by email"
              autoComplete="off"
              className="h-8 min-h-0 flex-1 rounded-full border-0 bg-transparent px-2 py-1 focus:ring-0"
            />
            <GuestRole role={role} label="New guest role" change={setRole} />
            <Button
              type="submit"
              aria-label="Add guest"
              disabled={!address || duplicate}
              className="size-8 min-h-0 rounded-full p-0 pointer-coarse:min-h-8"
            >
              <Plus size={18} />
            </Button>
          </form>
          {duplicate && (
            <p role="status" className="mt-2 text-xs text-danger">
              This email is already on the list.
            </p>
          )}
          <p className="mt-2 text-xs text-muted">Guest preview only. No invitations are sent.</p>
          {guests.length > 0 && (
            <ul
              aria-label="Board guests"
              className="mt-2 max-h-36 divide-y divide-line overflow-y-auto"
            >
              {guests.map((guest) => (
                <li key={guest.email} className="flex items-center gap-1 py-1.5">
                  <Avatar
                    name={guest.email.toUpperCase()}
                    className="mr-1 size-7 bg-violet-100 text-xs text-accent"
                  />
                  <span
                    className="min-w-0 flex-1 truncate text-[13px] font-medium"
                    title={guest.email}
                  >
                    {guest.email}
                  </span>
                  <GuestRole
                    label={`Role for ${guest.email}`}
                    role={guest.role}
                    change={(role) =>
                      setGuests((previous) =>
                        previous.map((item) =>
                          item.email === guest.email ? { ...item, role } : item,
                        ),
                      )
                    }
                  />
                  <Button
                    variant="danger"
                    aria-label={`Remove ${guest.email}`}
                    onClick={() =>
                      setGuests((previous) => previous.filter((item) => item.email !== guest.email))
                    }
                  >
                    <Close size={14} />
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </section>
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
              {published ? 'Anyone with the link · View only' : 'Organization only'}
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
