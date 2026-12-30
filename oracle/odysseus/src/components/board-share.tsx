import { Dropdown } from './dropdown'
import { Link, useRouteContext } from '@tanstack/react-router'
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
import { Check, Close, Edit, Eye, Globe, LinkIcon, Plus, UserIcon } from './icons'
import { useOperation } from './primitives'
import { Input, Button } from './ui'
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
    <Dropdown
      label={label}
      value={role}
      onChange={change}
      disabled={disabled}
      appearance="inline"
      controlSize="embedded"
      className="shrink-0"
      options={roles.map(({ label, description, Icon }) => ({
        value: label,
        label,
        description,
        icon: <Icon className="text-muted" />,
      }))}
    />
  )
}

export function ShareContent() {
  const { board, viewer, submit } = useWorkspace()
  const { organizationId } = useRouteContext({ from: '__root__' })
  const { data } = authClient.useListOrganizations()
  const team = data?.find((item) => item.id === organizationId)
  const { busy, error, run } = useOperation()
  const { published } = board
  const manage = can(viewer.role, 'board.publish')
  return (
    <div className="border-t border-line">
      <div className="space-y-4 py-4">
        {can(viewer.role, 'board.guests') && <GuestManager key={board.id} boardId={board.id} />}
        <section className="space-y-3 pb-1 not-first:pt-1">
          <h3 className="text-[13px] font-semibold">Organization access</h3>
          <div className="flex items-center gap-2.5">
            <Avatar
              square
              name={team?.name ?? 'Organization'}
              image={team?.logo}
              className="size-8 text-xs text-violet-800"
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
            <div className="flex flex-wrap gap-x-4 gap-y-1 pl-[42px] text-xs font-medium text-accent">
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
            className={`grid size-8 shrink-0 place-items-center rounded-full ${published ? 'bg-accent/15 text-accent' : 'bg-soft text-muted'}`}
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
        <p className="-mt-2 pl-[42px] text-xs text-muted" id="public-scope">
          Public links show cards, comments and photos without sign-in.
          {!manage && ' Only owners and admins can change access.'}
        </p>
        {error}
      </div>
      <ShareFooter
        key={published && manage ? 'public' : 'organization'}
        boardId={board.id}
        published={published && manage}
        busy={busy}
      />
    </div>
  )
}

// The board carries publication status. Only managers can fetch a public URL.
// Changing link types remounts the footer so revoked keys and feedback are cleared.
function ShareFooter({
  boardId,
  busy,
  published,
}: {
  boardId: string
  busy: boolean
  published: boolean
}) {
  const [publicKey, setPublicKey] = useState<string | null>()
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    if (!published) return
    let current = true
    api.sharing(boardId).then(
      ({ publicKey }) => {
        if (current) setPublicKey(publicKey)
      },
      () => {
        if (current) setPublicKey(null)
      },
    )
    return () => {
      current = false
    }
  }, [boardId, published, attempt])

  const [feedback, setFeedback] = useState<'copied' | 'failed'>()
  useEffect(() => {
    if (feedback !== 'copied') return
    const timer = setTimeout(() => setFeedback(undefined), 2500)
    return () => clearTimeout(timer)
  }, [feedback])

  async function copy() {
    if (published && !publicKey) return
    const path = published ? `/public/${publicKey}` : `/b/${boardId}`
    try {
      await navigator.clipboard.writeText(new URL(path, window.location.origin).href)
      setFeedback('copied')
    } catch {
      setFeedback('failed')
    }
  }

  return (
    <div className="flex items-center justify-between gap-3 border-t border-line pt-5 pb-4">
      <div className="text-xs leading-[1.45] text-muted">
        <p>
          <strong className="font-semibold text-ink">
            {published ? 'Public link' : 'Organization link'}
          </strong>
        </p>
        {!published ? (
          <p>Sign-in required</p>
        ) : publicKey ? (
          <a
            className="workspace-arrival block font-medium text-accent hover:underline"
            href={`/public/${publicKey}`}
            target="_blank"
            rel="noreferrer"
          >
            Preview public board
          </a>
        ) : publicKey === null ? (
          <Button
            variant="text"
            className="text-xs"
            onClick={() => {
              setPublicKey(undefined)
              setAttempt((n) => n + 1)
            }}
          >
            Link unavailable. Retry
          </Button>
        ) : (
          <p>Loading link…</p>
        )}
        <p role="status" className={feedback === 'failed' ? 'mt-1 text-danger' : 'sr-only'}>
          {feedback === 'failed'
            ? 'Couldn’t copy. Allow clipboard access and try again.'
            : feedback === 'copied'
              ? 'Board link copied'
              : ''}
        </p>
      </div>
      <Button
        controlSize="sm"
        className="shrink-0 rounded-xl bg-transparent bg-none px-4 text-ink shadow-none inset-ring-0 enabled:hover:bg-soft focus-visible:bg-soft"
        disabled={busy || (published && !publicKey)}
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
      {!failed && (
        <p className="mb-2 text-xs leading-4 text-muted">
          Guests get access to this board only.{' '}
          {directory?.mailEnabled
            ? 'We’ll email an invitation.'
            : 'Share the invitation link after adding a guest.'}
        </p>
      )}
      <form
        onSubmit={(event) => {
          event.preventDefault()
          if (!address || duplicate || !directory) return
          change({ type: 'invite', email: address, role: role === 'Viewer' ? 'viewer' : 'editor' })
        }}
        className="flex h-10 items-center gap-1 rounded-full border border-line bg-soft p-[3px] transition-colors hover:border-ink/25 focus-within:border-accent/60"
      >
        <UserIcon className="ml-2 hidden text-muted min-[370px]:block" />
        <Input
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
          controlSize="embedded"
          className="flex-1 rounded-full border-0 bg-transparent px-2 focus:ring-0"
        />
        <GuestRole role={role} label="New guest role" change={setRole} disabled={busy} />
        <Button
          type="submit"
          aria-label="Add guest"
          title="Invite guest"
          disabled={!address || duplicate || busy || !directory}
          controlSize="embedded"
          className="size-8 shrink-0 rounded-full p-0"
        >
          <Plus size={18} />
        </Button>
      </form>
      {failed && (
        <Button variant="text" onClick={() => setReload((n) => n + 1)}>
          Couldn’t load guests. Retry
        </Button>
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
  const removeTrigger = useRef<HTMLButtonElement>(null)
  const keepButton = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    if (remove) keepButton.current?.focus()
  }, [remove])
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
          className="mr-1 size-7 bg-violet-100 text-xs text-violet-800"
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
        {!remove && (
          <>
            <GuestRole
              label={`Role for ${guest.email}`}
              disabled={busy}
              role={guest.role === 'editor' ? 'Editor' : 'Viewer'}
              change={(role) =>
                change({
                  type: 'role',
                  id: guest.id,
                  role: role === 'Editor' ? 'editor' : 'viewer',
                })
              }
            />
            <button
              ref={removeTrigger}
              type="button"
              className="grid size-8 shrink-0 place-items-center rounded-full text-muted enabled:hover:bg-rose-400/10 enabled:hover:text-danger"
              aria-label={`Remove ${guest.email}`}
              disabled={busy}
              onClick={() => setRemove(true)}
            >
              <Close size={14} />
            </button>
          </>
        )}
      </div>
      {remove ? (
        <div className="mt-2 flex flex-wrap items-center justify-between gap-1 rounded-xl bg-soft p-1 pl-3 text-xs">
          <span>{guest.accepted ? 'Remove access?' : 'Revoke invitation?'}</span>
          <div className="ml-auto flex items-center gap-1 font-medium">
            <button
              ref={keepButton}
              type="button"
              disabled={busy}
              className="h-8 rounded-lg px-2 text-muted hover:bg-soft hover:text-ink pointer-coarse:h-9"
              onClick={() => {
                setRemove(false)
                requestAnimationFrame(() => removeTrigger.current?.focus({ preventScroll: true }))
              }}
            >
              Keep
            </button>
            <button
              type="button"
              disabled={busy}
              className="h-8 rounded-lg bg-rose-400/10 px-2.5 text-danger enabled:hover:bg-rose-400/20 pointer-coarse:h-9"
              onClick={() => change({ type: 'revoke', id: guest.id })}
            >
              Remove
            </button>
          </div>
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
        <Input
          aria-label="Guest invitation link"
          readOnly
          value={url}
          onFocus={(e) => e.currentTarget.select()}
        />
      )}
    </li>
  )
}
