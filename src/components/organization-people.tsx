import { Link } from '@tanstack/react-router'
import { useEffect, useState } from 'react'
import { authClient } from '../client/auth-client'
import { Check, Copy, Plus, Search, Trash } from './icons'
import { MemberWork, useMemberWork } from './member-work'
import { canManage } from './organization-entry'
import { Modal, useOperation } from './primitives'
import { Button, buttonStyle, Hint, PanelForm } from './ui'
import { Avatar } from './workspace-menus'

type Role = 'member' | 'admin' | 'owner'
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
  const owner = role.split(',').includes('owner')
  const manage = canManage(role)
  const [members, setMembers] = useState<Member[]>([])
  const [search, setSearch] = useState('')
  const [roleFilter, setRoleFilter] = useState('')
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
      const result = await authClient.organization.listMembers({
        query: { organizationId: id, limit: 100 },
      })
      if (!current) return
      if (result.error) {
        setStatus('error')
        return
      }
      setMembers(result.data.members)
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
        (!roleFilter || m.role.split(',').includes(roleFilter)) &&
        [m.user.name, m.user.email, m.role].some((value) => value.toLowerCase().includes(query)),
    )
    .sort(
      (a, b) =>
        Number(b.userId === data?.user.id) - Number(a.userId === data?.user.id) ||
        a.user.name.localeCompare(b.user.name) ||
        a.user.email.localeCompare(b.user.email),
    )

  const lastOwner = members.filter((m) => m.role.split(',').includes('owner')).length <= 1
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
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 text-base font-semibold tracking-tight">
          Members
          <span
            className="rounded-lg bg-soft px-2 py-0.5 text-[13px] tabular-nums text-muted"
            aria-live="polite"
          >
            {filtered.length === members.length
              ? members.length
              : `${filtered.length} of ${members.length}`}
          </span>
        </h2>
        {manage && (
          <Link
            to="/organizations/$organizationId/settings"
            params={{ organizationId: id }}
            search={{ section: 'Invitations' }}
            className={buttonStyle('primary', 'rounded-full')}
          >
            <Plus /> Invite people
          </Link>
        )}
      </div>
      <div className="flex items-center gap-2">
        <label className="relative flex-1">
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
        <select
          aria-label="Filter by role"
          className="w-auto rounded-full text-[13px] font-medium"
          value={roleFilter}
          onChange={(event) => setRoleFilter(event.target.value)}
        >
          <option value="">All roles</option>
          <option value="owner">Owners</option>
          <option value="admin">Admins</option>
          <option value="member">Members</option>
        </select>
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
          const isOwner = member.role.split(',').includes('owner')
          const edit = manage && !self && (!isOwner || owner)
          const total = work.counts?.get(member.id) ?? 0
          return (
            <li
              key={member.id}
              className="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-x-3 gap-y-1.5 py-3 sm:grid-cols-[auto_minmax(0,1fr)_auto]"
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
                    <select
                      aria-label={`Role for ${member.user.email}`}
                      className="w-auto min-h-8 rounded-full bg-soft py-1 text-[13px] font-medium pointer-coarse:min-h-10"
                      value={member.role}
                      onChange={(e) => setChange({ member, action: e.target.value as Role })}
                    >
                      <option value="member">Member</option>
                      <option value="admin">Admin</option>
                      {owner && <option value="owner">Owner</option>}
                    </select>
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
                    {self && !(isOwner && lastOwner) && (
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
              setRoleFilter('')
            }}
          >
            Clear filters
          </Button>
        </div>
      )}
      <details className="rounded-xl bg-soft p-4 text-[13px] leading-relaxed">
        <summary className="cursor-pointer font-semibold">What can each role do?</summary>
        <p className="mt-2">
          Members can work on boards. Admins can also manage settings, invite people and change
          member and admin roles. Owners can grant and revoke ownership. The last owner must promote
          another owner before leaving.
        </p>
      </details>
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

export function Invitations({ id, name }: { id: string; name: string }) {
  const [email, setEmail] = useState('')
  const [role, setRole] = useState<'member' | 'admin'>('member')
  const [pending, setPending] = useState<Invite[]>([])
  const [reload, setReload] = useState(0)
  const [notice, setNotice] = useState('')
  const [failed, setFailed] = useState(false)
  const [loading, setLoading] = useState(true)
  const { busy, run, error, clearError } = useOperation()
  useEffect(() => {
    let current = true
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
            setNotice('Invitation created. Copy the link or open an email draft below.')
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
          <label>
            Role
            <select
              value={role}
              disabled={busy}
              onChange={(e) => setRole(e.target.value === 'admin' ? 'admin' : 'member')}
            >
              <option value="member">Member</option>
              <option value="admin">Admin</option>
            </select>
          </label>
          <Button type="submit" disabled={busy || !email.trim()} className="h-10">
            <Plus />
            Invite
          </Button>
        </div>
        <Hint>
          This gives access to every board in {name}. Invitations appear in OpenBoard. To notify
          someone by email, send the draft yourself.
        </Hint>
        {error}
        {notice && (
          <p role="status" className="text-success">
            {notice}
          </p>
        )}
      </PanelForm>
      <div className="space-y-3">
        <h2 className="text-base font-semibold">
          Pending invitations{!loading && !failed && pending.length > 0 && ` (${pending.length})`}
        </h2>
        {loading ? (
          <p role="status">Loading…</p>
        ) : failed ? (
          <Button variant="text" onClick={() => setReload(reload + 1)}>
            Couldn’t load invitations. Retry
          </Button>
        ) : pending.length === 0 ? (
          <Hint>No pending invitations.</Hint>
        ) : (
          pending.map((invite) => (
            <Pending
              key={invite.id}
              invite={invite}
              name={name}
              refresh={() => {
                clearError()
                setNotice('Invitation revoked.')
                setReload((value) => value + 1)
              }}
            />
          ))
        )}
      </div>
    </div>
  )
}

function Pending({ invite, name, refresh }: { invite: Invite; name: string; refresh: () => void }) {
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
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <Button variant="secondary" disabled={busy} onClick={() => void copy()}>
            {copied ? <Check /> : <Copy />}
            {copied ? 'Copied' : 'Copy link'}
          </Button>
          <a className={buttonStyle('secondary')} href={draft}>
            Email draft
          </a>
          <Button
            variant="text"
            className="text-danger"
            disabled={busy}
            onClick={() => setCancel(true)}
          >
            Revoke
          </Button>
        </div>
      </div>
      {cancel && (
        <div className="flex flex-wrap items-center gap-3">
          <span>Revoke this invitation?</span>
          <Button
            variant="destructive"
            disabled={busy}
            onClick={() =>
              void run(async () => {
                check(await authClient.organization.cancelInvitation({ invitationId: invite.id }))
                refresh()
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
