import {
  Select,
  SelectContent,
  SelectItem,
  SelectItemIndicator,
  SelectTrigger,
} from '@ui-sdk/react/select'
import { Tooltip, TooltipContent, TooltipTrigger } from '@ui-sdk/react/tooltip'
import { useEffect, useState } from 'react'
import { authClient } from '../client/auth-client'
import { deliveryLabel, deliveryPollDelays, type Delivery } from '../domain/guests'
import { organizationMail } from '../server/invitations'
import { can, canLeave, canManageMember, hasRole, type Role } from '../domain/permissions'
import { Check, ChevronDown, Copy, HelpIcon, Plus, Search, Trash } from './icons'
import { MemberWork, useMemberWork } from './member-work'
import { Modal, useOperation } from './primitives'
import { Button, buttonStyle, Hint, PanelForm } from './ui'
import { Avatar } from './workspace-menus'

const roleLabels = {
  all: 'All roles',
  owner: 'Owners',
  admin: 'Admins',
  member: 'Members',
} satisfies Record<Role | 'all', string>
const inviteRoles = { member: 'Member', admin: 'Admin' }
const memberRoles = { ...inviteRoles, owner: 'Owner' }

function RoleSelect<T extends string>({
  label,
  value,
  options,
  onChange,
  disabled,
  compact,
}: {
  label: string
  value: string
  options: Partial<Record<T, string>>
  onChange: (role: T) => void
  disabled?: boolean
  compact?: boolean
}) {
  const keys = Object.keys(options) as T[]
  const selected = keys.find((key) => key === value)
  return (
    <Select
      value={value}
      disabled={disabled}
      onValueChange={(next) => {
        const role = keys.find((key) => key === next)
        if (role && role !== value) onChange(role)
      }}
    >
      <SelectTrigger
        aria-label={label}
        className={`flex shrink-0 items-center justify-between gap-2 rounded-full border border-line bg-white px-3 text-[13px] font-medium shadow-card motion-safe:transition enabled:hover:border-ink/25 enabled:hover:shadow-float aria-expanded:border-accent disabled:opacity-50 ${compact ? 'h-8 w-26 pointer-coarse:h-10' : 'h-10 min-w-29'}`}
      >
        {selected ? options[selected] : value}
        <ChevronDown size={15} className="text-muted" />
      </SelectTrigger>
      <SelectContent
        align="end"
        sideOffset={6}
        collisionPadding={8}
        className="z-30 max-h-(--available-height) w-40 overflow-y-auto rounded-2xl border border-line bg-white p-1.5 font-account shadow-panel"
      >
        {keys.map((value) => (
          <SelectItem
            key={value}
            value={value}
            label={options[value]}
            className="flex min-h-10 cursor-pointer items-center justify-between rounded-xl px-2.5 text-[13px] font-medium data-highlighted:bg-accent/10 data-highlighted:text-accent"
          >
            {options[value]}
            <SelectItemIndicator className="text-accent">
              <Check size={16} />
            </SelectItemIndicator>
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
}

const roleColumns = ['member', 'admin', 'owner'] as const
const capabilities = [
  ['View all boards', 'board.read'],
  ['Create boards', 'board.create'],
  ['Edit cards', 'card.update'],
  ['Manage public links', 'board.publish'],
  ['Manage board guests', 'board.guests'],
  ['Delete boards', 'board.delete'],
  ['Delete lists', 'list.delete'],
  ['Delete cards', 'card.delete'],
  ['Delete your own comments', 'comment.delete'],
  ['Invite people', 'invitation.create'],
  ['Revoke invitations', 'invitation.cancel'],
  ['Edit organization', 'organization.update'],
  ['Change member roles', 'member.update'],
  ['Remove members', 'member.delete'],
  ['Manage ownership', 'member.grantOwnership'],
] as const

function RoleHelp() {
  return (
    <Tooltip toggleable>
      <TooltipTrigger
        type="button"
        aria-label="What can each role do?"
        className="grid size-7 place-items-center rounded-full text-muted hover:bg-accent/10 hover:text-accent"
      >
        <HelpIcon size={16} />
      </TooltipTrigger>
      <TooltipContent
        sideOffset={6}
        collisionPadding={12}
        className="z-40 w-96 max-h-[calc(100dvh-1.5rem)] max-w-[calc(100vw-1.5rem)] space-y-3 overflow-y-auto rounded-2xl bg-charcoal p-3.5 font-account text-xs leading-relaxed text-white shadow-panel"
      >
        <table className="w-full text-center">
          <caption className="mb-2 text-left text-sm font-semibold">
            Organization permissions
          </caption>
          <thead>
            <tr className="text-white/75">
              <th scope="col" className="text-left font-medium">
                Action
              </th>
              {roleColumns.map((role) => (
                <th key={role} scope="col" className="font-medium">
                  {memberRoles[role]}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {capabilities.map(([label, action]) => (
              <tr key={action} className="border-t border-white/10">
                <th scope="row" className="py-1 text-left font-normal">
                  {label}
                </th>
                {roleColumns.map((role) => (
                  <td key={role}>
                    {can(role, action) ? (
                      <>
                        <span className="sr-only">Yes</span>
                        <Check className="mx-auto text-emerald-300" size={14} />
                      </>
                    ) : (
                      <>
                        <span className="sr-only">No</span>
                        <span aria-hidden="true" className="text-white/45">
                          —
                        </span>
                      </>
                    )}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
        <p className="text-white/80">
          Only owners can manage other owners or grant or revoke ownership. The last owner must
          promote someone else before leaving.
        </p>
      </TooltipContent>
    </Tooltip>
  )
}

type Member = {
  id: string
  userId: string
  role: string
  user: { name: string; email: string; image?: string | null }
}
type Invite = { id: string; email: string; role?: string | null; expiresAt: Date | string }
type Change = { member: Member; action: 'remove' | 'leave' | Role }

function openCount(total: number) {
  return `${total} open ${total === 1 ? 'card' : 'cards'}`
}

function check(result: { error: { message?: string } | null }) {
  if (result.error)
    throw new Error(result.error.message || 'Couldn’t update the organization. Try again.')
}

export function People({ id, role }: { id: string; role: string }) {
  const { data } = authClient.useSession()
  const grantOwnership = can(role, 'member.grantOwnership')
  const [members, setMembers] = useState<Member[]>([])
  const [search, setSearch] = useState('')
  const [roleFilter, setRoleFilter] = useState<Role | 'all'>('all')
  const [change, setChange] = useState<Change>()
  const [review, setReview] = useState<Member | null>()
  const work = useMemberWork(id)
  const former = work.counts?.get(null) ?? 0
  const [attempt, setAttempt] = useState(0)
  const [status, setStatus] = useState<'loading' | 'error' | 'ready'>('loading')
  const [notice, setNotice] = useState('')
  useEffect(() => {
    let current = true
    if (attempt) setStatus('loading')
    async function load() {
      // The leave control needs the complete owner count, even on large teams.
      const roster = new Map<string, Member>()
      let offset = 0
      while (current) {
        const result = await authClient.organization.listMembers({
          query: { organizationId: id, limit: 100, offset, sortBy: 'id' },
        })
        if (!current) return
        if (result.error) {
          setStatus('error')
          return
        }
        const { members, total } = result.data
        for (const member of members) roster.set(member.id, member)
        offset += members.length
        if (offset >= total) break
        if (!members.length) throw new Error('Incomplete membership list')
      }
      setMembers([...roster.values()])
      setStatus('ready')
    }
    void load().catch(() => {
      if (current) setStatus('error')
    })
    return () => {
      current = false
    }
  }, [id, attempt])
  const query = search.trim().toLowerCase()
  const filtered = members
    .filter(
      (m) =>
        (roleFilter === 'all' || hasRole(m.role, roleFilter)) &&
        [m.user.name, m.user.email, m.role].some((value) => value.toLowerCase().includes(query)),
    )
    .sort(
      (a, b) =>
        Number(b.userId === data?.user.id) - Number(a.userId === data?.user.id) ||
        a.user.name.localeCompare(b.user.name) ||
        a.user.email.localeCompare(b.user.email),
    )

  if (status === 'loading') return <p role="status">Loading members…</p>
  if (status === 'error')
    return (
      <p role="alert">
        Couldn’t load members.{' '}
        <Button variant="text" onClick={() => setAttempt(attempt + 1)}>
          Retry
        </Button>
      </p>
    )
  return (
    <div className="space-y-4">
      <div className="flex items-center gap-2">
        <span className="text-[13px] text-muted" aria-live="polite">
          {filtered.length === members.length
            ? members.length
            : `${filtered.length} of ${members.length}`}{' '}
          {members.length === 1 ? 'member' : 'members'}
        </span>
        <RoleHelp />
      </div>
      <div className="flex items-center gap-2">
        <label className="relative min-w-0 flex-1">
          <Search className="absolute top-3 left-3 text-muted" />
          <input
            type="search"
            aria-label="Find members"
            placeholder="Search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="rounded-full pl-9"
          />
        </label>
        <RoleSelect<Role | 'all'>
          label="Filter by role"
          value={roleFilter}
          options={roleLabels}
          onChange={setRoleFilter}
        />
      </div>
      {notice && (
        <p role="status" className="text-success">
          {notice}
        </p>
      )}
      {work.failed && (
        <Button variant="text" onClick={work.refresh}>
          Couldn’t load assignments. Retry
        </Button>
      )}
      {former > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-1 rounded-xl bg-amber-50 px-3 py-2 text-[13px]">
          <span>{openCount(former)} assigned to former members</span>
          <Button variant="text" className="min-h-8" onClick={() => setReview(null)}>
            Review cards
          </Button>
        </div>
      )}
      <ul aria-label="Organization members" className="divide-y divide-line">
        {filtered.map((member) => {
          const self = member.userId === data?.user.id
          const edit = canManageMember(role, member.role, self)
          const total = work.counts?.get(member.id) ?? 0
          return (
            <li
              key={member.id}
              className="-mx-2 grid rounded-lg px-2 transition-colors hover:bg-white/90 focus-within:bg-white/90 grid-cols-[auto_minmax(0,1fr)] items-center gap-x-3 gap-y-1.5 py-3 sm:grid-cols-[auto_minmax(0,1fr)_auto]"
            >
              <Avatar name={member.user.name} image={member.user.image} className="size-9" />
              <div className="min-w-0">
                <p className="truncate font-semibold" title={member.user.name}>
                  {member.user.name}
                  {self && <span className="ml-2 text-xs font-normal text-muted">You</span>}
                </p>
                <p className="wrap-anywhere text-[13px] text-muted" title={member.user.email}>
                  {member.user.email}
                </p>
              </div>
              <div className="col-start-2 flex flex-wrap items-center gap-2 sm:col-start-3 sm:justify-end">
                {total > 0 && (
                  <Button
                    variant="text"
                    className="min-h-8 rounded-full px-1.5 text-xs hover:bg-soft"
                    aria-label={`${openCount(total)} for ${member.user.email}`}
                    onClick={() => setReview(member)}
                  >
                    {openCount(total)}
                  </Button>
                )}
                {edit ? (
                  <>
                    <RoleSelect<Role>
                      compact
                      label={`Role for ${member.user.email}`}
                      value={member.role}
                      options={grantOwnership ? memberRoles : inviteRoles}
                      onChange={(action) => setChange({ member, action })}
                    />
                    <Button
                      variant="danger"
                      aria-label={`Remove ${member.user.email}`}
                      title="Remove member"
                      onClick={() => setChange({ member, action: 'remove' })}
                    >
                      <Trash />
                    </Button>
                  </>
                ) : (
                  <>
                    <span className="rounded-full bg-soft px-3 py-1.5 text-[13px] font-medium capitalize">
                      {member.role}
                    </span>
                    {self && canLeave(member.role, members) && (
                      <Button variant="text" onClick={() => setChange({ member, action: 'leave' })}>
                        Leave
                      </Button>
                    )}
                  </>
                )}
              </div>
            </li>
          )
        })}
      </ul>
      {!filtered.length && (
        <div className="space-y-2 py-4 text-center">
          <p role="status" className="text-muted">
            No members match these filters.
          </p>
          <Button
            variant="text"
            onClick={() => {
              setSearch('')
              setRoleFilter('all')
            }}
          >
            Clear filters
          </Button>
        </div>
      )}

      {review !== undefined && (
        <MemberWork
          organizationId={id}
          memberId={review?.id ?? null}
          name={review?.user.name ?? 'Former members'}
          close={() => setReview(undefined)}
        />
      )}
      {change && (
        <ConfirmChange
          change={change}
          total={work.counts?.get(change.member.id)}
          id={id}
          close={() => setChange(undefined)}
          done={() => {
            if (change.action === 'remove') work.refresh()
            setNotice(change.action === 'remove' ? 'Member removed.' : 'Role updated.')
            setMembers((current) =>
              change.action === 'remove'
                ? current.filter((m) => m.id !== change.member.id)
                : current.map((m) =>
                    m.id === change.member.id ? { ...m, role: change.action } : m,
                  ),
            )
            setChange(undefined)
          }}
        />
      )}
    </div>
  )
}

function ConfirmChange({
  id,
  total,
  change: { member, action },
  close,
  done,
}: {
  id: string
  total?: number
  change: Change
  close: () => void
  done: () => void
}) {
  const { busy, run, error } = useOperation()
  const leaving = action === 'leave'
  const removing = action === 'remove'
  const title = leaving ? 'Leave organization' : removing ? 'Remove member' : 'Change role'
  return (
    <Modal
      title={title}
      onDismiss={() => {
        if (!busy) close()
      }}
    >
      <div className="space-y-4">
        <p className="wrap-anywhere">
          {leaving
            ? 'You’ll need a new invitation to rejoin.'
            : removing
              ? `Remove ${member.user.email} from this organization?`
              : `Change ${member.user.email} from ${member.role} to ${action}?`}
        </p>
        {action === 'owner' && <Hint>Owners can grant ownership and manage other owners.</Hint>}
        {(removing || leaving) && (
          <Hint>
            {total
              ? `${openCount(total)} will show “Former member” until reassigned.`
              : 'Any cards assigned to this person will stay on their boards as “Former member”.'}
          </Hint>
        )}
        {error}
        <div className="flex justify-end gap-2">
          <Button data-focus variant="secondary" disabled={busy} onClick={close}>
            Cancel
          </Button>
          <Button
            variant={leaving || removing ? 'destructive' : 'primary'}
            disabled={busy}
            onClick={() =>
              void run(async () => {
                if (action === 'leave') {
                  check(await authClient.organization.leave({ organizationId: id }))
                  window.location.assign('/')
                  return
                }
                if (action === 'remove')
                  check(
                    await authClient.organization.removeMember({
                      organizationId: id,
                      memberIdOrEmail: member.id,
                    }),
                  )
                else
                  check(
                    await authClient.organization.updateMemberRole({
                      organizationId: id,
                      memberId: member.id,
                      role: action,
                    }),
                  )
                done()
              })
            }
          >
            {busy ? 'Saving…' : title}
          </Button>
        </div>
      </div>
    </Modal>
  )
}

function EmptyInvitations() {
  return (
    <div className="flex flex-col items-center border-t border-line px-3 pt-8 pb-4 text-center">
      <svg viewBox="0 0 216 120" className="mb-3 w-48" aria-hidden="true">
        <ellipse cx="104" cy="108" rx="60" ry="5" fill="#252523" opacity=".06" />
        <path
          d="M12 70c24 24 54-12 28-15-24-3 2 46 82-9 17-12 20-17 40-20"
          stroke="#9586bd"
          strokeWidth="1.5"
          strokeDasharray="3 5"
          fill="none"
          strokeLinecap="round"
        />
        <g transform="rotate(-7 102 69)" className="drop-shadow-sm">
          <path d="M57 54l39-28q6-4 12 0l39 28v42H57Z" fill="#8c75cc" />
          <rect x="66" y="29" width="72" height="62" rx="7" fill="white" stroke="#e5e1ed" />
          <rect x="90" y="34" width="24" height="24" rx="6" fill="#6850ba" />
          <image href="/mark.svg" x="94" y="38" width="16" height="16" />
          <path d="M82 64h40m-33 6h26" stroke="#ded9ee" strokeWidth="3" strokeLinecap="round" />
          <path d="M57 54l46 29 44-29v39q0 9-9 9H66q-9 0-9-9Z" fill="#c2b4ef" />
          <path d="M58 98l39-23q5-3 10 0l39 23q-2 5-9 5H67q-7 0-9-5" fill="#e0d8fb" />
        </g>
        <path fill="#5d479e" d="M161 29l6 12 27-34Z" />
        <path fill="#997ee2" d="M144 22l50-15-33 22Z" />
        <path fill="#795bc5" d="M167 32l27-25-11 34Z" />
        <path
          d="M48 24v10m-5-5h10m119 43v8m-4-4h8"
          stroke="#e88a46"
          strokeWidth="2.5"
          strokeLinecap="round"
        />
      </svg>
      <h2 className="text-base font-semibold tracking-tight">No pending invitations.</h2>
      <p className="mt-1 max-w-xs text-[13px] leading-5 text-muted">
        Invitations stay here until they’re accepted, revoked or expire.
      </p>
    </div>
  )
}

export function Invitations({
  id,
  name,
  role: actorRole,
}: {
  id: string
  name: string
  role: string
}) {
  const [email, setEmail] = useState('')
  const [role, setRole] = useState<'member' | 'admin'>('member')
  const [pending, setPending] = useState<Invite[]>([])
  const [mail, setMail] = useState<Awaited<ReturnType<typeof organizationMail>>>(null)
  const [reload, setReload] = useState(0)
  const [notice, setNotice] = useState('')
  const [failed, setFailed] = useState(false)
  const [loading, setLoading] = useState(true)
  const { busy, run, error, clearError } = useOperation()
  useEffect(() => {
    let current = true
    let timer: ReturnType<typeof setTimeout>
    async function checkMail(attempt = 0) {
      const result = await organizationMail({ data: id }).catch(() => null)
      if (!current) return
      setMail(result)
      const delay = deliveryPollDelays[attempt]
      if (delay && result?.deliveries.some((row) => row.status === 'queued'))
        timer = setTimeout(() => void checkMail(attempt + 1), delay)
    }
    void checkMail()
    if (reload) setLoading(true)
    authClient.organization
      .listInvitations({ query: { organizationId: id } })
      .then((result) => {
        if (!current) return
        setFailed(!!result.error)
        if (result.data)
          setPending(
            result.data.filter(
              (i) => i.status === 'pending' && new Date(i.expiresAt).getTime() > Date.now(),
            ),
          )
      })
      .catch(() => {
        if (current) setFailed(true)
      })
      .finally(() => {
        if (current) setLoading(false)
      })
    return () => {
      current = false
      clearTimeout(timer)
    }
  }, [id, reload])
  return (
    <div className="space-y-6 wrap-anywhere">
      <PanelForm
        className="gap-3"
        onSubmit={(event) => {
          event.preventDefault()
          setNotice('')
          void run(async () => {
            const result = await authClient.organization.inviteMember({
              organizationId: id,
              email: email.trim(),
              role,
            })
            if (result.error?.code === 'USER_IS_ALREADY_A_MEMBER_OF_THIS_ORGANIZATION')
              throw new Error(
                'This person is already a member. You can change their role under Members.',
              )
            if (result.error?.code === 'USER_IS_ALREADY_INVITED_TO_THIS_ORGANIZATION') {
              setReload((value) => value + 1)
              throw new Error(
                'An invitation is already pending for this address. Copy its link below.',
              )
            }
            check(result)
            setEmail('')
            setRole('member')
            setNotice(
              mail?.enabled
                ? 'Invitation created. Check email status below.'
                : 'Invitation created. Share the link below.',
            )
            setReload(reload + 1)
          })
        }}
      >
        <div className="grid grid-cols-[1fr_auto] items-end gap-2 sm:grid-cols-[minmax(0,1fr)_auto_auto]">
          <label className="col-span-full sm:col-span-1">
            Email address
            <input
              type="email"
              required
              placeholder="name@company.com"
              value={email}
              disabled={busy}
              onChange={(e) => {
                setEmail(e.target.value)
                clearError()
                setNotice('')
              }}
            />
          </label>
          <div className="flex flex-col gap-1">
            <div className="flex items-center text-[13px] font-medium">
              Role
              <RoleHelp />
            </div>
            <RoleSelect<keyof typeof inviteRoles>
              label="Invitation role"
              value={role}
              options={inviteRoles}
              disabled={busy}
              onChange={setRole}
            />
          </div>
          <Button type="submit" disabled={busy || !email.trim()} className="h-10">
            <Plus />
            Invite
          </Button>
        </div>
        <Hint>
          After joining, people can edit every board in {name}.{' '}
          {mail?.enabled
            ? 'We’ll send an email and show the invitation in OpenBoard.'
            : 'Invitations appear in OpenBoard. You can also share a link.'}
        </Hint>
        {error}
        {notice && (
          <p role="status" className="text-success">
            {notice}
          </p>
        )}
      </PanelForm>
      <div className="space-y-3">
        {(loading || failed || pending.length > 0) && (
          <h2 className="text-base font-semibold">
            Pending invitations{!loading && !failed && pending.length > 0 && ` (${pending.length})`}
          </h2>
        )}
        {loading ? (
          <p role="status">Loading…</p>
        ) : failed ? (
          <Button variant="text" onClick={() => setReload(reload + 1)}>
            Couldn’t load invitations. Retry
          </Button>
        ) : pending.length === 0 ? (
          <EmptyInvitations />
        ) : (
          pending.map((invite) => (
            <Pending
              key={invite.id}
              canRevoke={can(actorRole, 'invitation.cancel')}
              invite={invite}
              name={name}
              organizationId={id}
              mailEnabled={!!mail?.enabled}
              delivery={mail?.deliveries.find((row) => row.id === invite.id)?.status}
              refresh={(message) => {
                clearError()
                setNotice(message)
                setReload((value) => value + 1)
              }}
            />
          ))
        )}
      </div>
    </div>
  )
}

function Pending({
  invite,
  name,
  organizationId,
  mailEnabled,
  delivery,
  refresh,
  canRevoke,
}: {
  canRevoke: boolean
  invite: Invite
  name: string
  organizationId: string
  mailEnabled: boolean
  delivery?: Delivery | null
  refresh: (message: string) => void
}) {
  const { run, error, busy } = useOperation()
  const [copied, setCopied] = useState(false)
  const [cancel, setCancel] = useState(false)
  const [manual, setManual] = useState(false)
  async function copy() {
    try {
      await navigator.clipboard.writeText(url)
      setCopied(true)
      setManual(false)
    } catch {
      setManual(true)
      setCopied(false)
    }
  }
  useEffect(() => {
    if (!copied) return
    const timer = setTimeout(() => setCopied(false), 2200)
    return () => clearTimeout(timer)
  }, [copied])
  const url = new URL(`/invitations/${invite.id}`, window.location.origin).href
  const draft = `mailto:${encodeURIComponent(invite.email)}?subject=${encodeURIComponent(`Join ${name} on OpenBoard`)}&body=${encodeURIComponent(`Sign in as ${invite.email} to join ${name}:\n${url}`)}`
  return (
    <div className="space-y-2 border-t border-line py-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="wrap-anywhere font-semibold">{invite.email}</p>
          <p className="text-[13px] text-muted">
            <span className="capitalize">{invite.role}</span> · Expires{' '}
            {new Date(invite.expiresAt).toLocaleDateString()}
          </p>
          {mailEnabled && (
            <p className="text-xs text-muted" aria-live="polite">
              {delivery
                ? deliveryLabel[delivery]
                : 'No recent email. Copy the link or resend later.'}
            </p>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <Button variant="secondary" disabled={busy} onClick={() => void copy()}>
            {copied ? <Check /> : <Copy />}
            {copied ? 'Copied' : 'Copy link'}
          </Button>
          {mailEnabled ? (
            <Button
              variant="secondary"
              disabled={busy || delivery === 'queued'}
              onClick={() =>
                void run(async () => {
                  if (invite.role !== 'admin' && invite.role !== 'member')
                    throw new Error('Create a member or admin invitation instead.')
                  check(
                    await authClient.organization.inviteMember({
                      organizationId,
                      email: invite.email,
                      role: invite.role,
                      resend: true,
                    }),
                  )
                  refresh('Resend requested. Repeated emails are limited to one per minute.')
                })
              }
            >
              Resend email
            </Button>
          ) : (
            <a className={buttonStyle('secondary')} href={draft}>
              Email draft
            </a>
          )}
          {canRevoke && (
            <Button
              variant="text"
              className="text-danger"
              disabled={busy}
              onClick={() => setCancel(true)}
            >
              Revoke
            </Button>
          )}
        </div>
      </div>
      {canRevoke && cancel && (
        <div className="flex flex-wrap items-center gap-3">
          <span>Revoke this invitation?</span>
          <Button
            variant="destructive"
            disabled={busy}
            onClick={() =>
              void run(async () => {
                check(await authClient.organization.cancelInvitation({ invitationId: invite.id }))
                refresh('Invitation revoked.')
              })
            }
          >
            Revoke invitation
          </Button>
          <Button variant="text" onClick={() => setCancel(false)}>
            Keep
          </Button>
        </div>
      )}
      {error}
      {manual && (
        <label>
          Copy this invitation link
          <input
            readOnly
            value={url}
            aria-label="Invitation link"
            onFocus={(e) => e.currentTarget.select()}
            onClick={(e) => e.currentTarget.select()}
          />
        </label>
      )}
    </div>
  )
}
