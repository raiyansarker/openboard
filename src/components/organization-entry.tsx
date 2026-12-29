import { Link } from '@tanstack/react-router'
import { useEffect, useState } from 'react'
import { authClient } from '../client/auth-client'
import type { organizationDirectory } from '../server/queries'
import { ArrowRight, Inbox, SettingsIcon, Users } from './icons'
import { useOperation } from './primitives'
import { useAccountNavigation } from './settings-draft'
import { Button } from './ui'
import { Avatar } from './workspace-menus'

export function useOrganizationRole(id: string) {
  const [role, setRole] = useState<string>()
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    let current = true
    if (attempt) setRole(undefined)
    authClient.organization
      .getActiveMemberRole({ query: { organizationId: id } })
      .then(({ data }) => {
        if (current) setRole(data?.role ?? '')
      })
      .catch(() => {
        if (current) setRole('')
      })
    return () => {
      current = false
    }
  }, [id, attempt])
  return { role, manage: !!role && canManage(role), retry: () => setAttempt((n) => n + 1) }
}

export function canManage(role: string) {
  return role.split(',').some((value) => value === 'admin' || value === 'owner')
}

export function OpenOrganization({ id, name }: { id: string; name: string }) {
  const { busy, run, error } = useOperation()
  const navigateAccount = useAccountNavigation()
  return (
    <div className="space-y-1">
      <Button
        variant="secondary"
        className="rounded-full"
        disabled={busy}
        aria-label={`Switch to ${name}`}
        onClick={() =>
          void run(() =>
            navigateAccount(async () => {
              const result = await authClient.organization.setActive({ organizationId: id })
              if (result.error)
                throw new Error('Couldn’t switch organizations. Check your access and try again.')
            }),
          )
        }
      >
        {busy ? 'Switching…' : 'Switch'} <ArrowRight size={15} />
      </Button>
      {error}
    </div>
  )
}

type Summary = Awaited<ReturnType<typeof organizationDirectory>>[number]
export function OrganizationEntry({ org, active }: { org: Summary; active: boolean }) {
  const to = '/organizations/$organizationId/settings'
  const params = { organizationId: org.id }
  const action =
    'flex items-center gap-1.5 rounded-full px-2.5 py-2 text-[13px] max-[380px]:[&_svg]:hidden font-medium text-muted hover:bg-soft hover:text-ink pointer-coarse:min-h-10'
  return (
    <div className="space-y-2">
      <div className="flex items-center gap-3">
        <Link
          to={to}
          params={params}
          className="flex min-w-0 flex-1 items-center gap-3 rounded-xl hover:text-accent"
          aria-label={`Settings for ${org.name}`}
        >
          <Avatar square name={org.name} image={org.logo} className="size-11 rounded-xl text-lg" />
          <span className="min-w-0">
            <strong className="block truncate text-base font-semibold" title={org.name}>
              {org.name}
            </strong>
            <span className="block truncate text-[13px] text-muted">@{org.slug}</span>
          </span>
        </Link>
        {active ? (
          <span className="flex items-center gap-1.5 rounded-full bg-violet-50 px-2.5 py-1 text-xs font-semibold text-accent">
            <span className="size-1.5 rounded-full bg-accent" /> Active
          </span>
        ) : (
          <OpenOrganization id={org.id} name={org.name} />
        )}
      </div>
      <p className="text-[13px] text-muted sm:ml-14">
        <span className="font-semibold capitalize text-ink">{org.role}</span> · {org.members}{' '}
        {org.members === 1 ? 'member' : 'members'} · {org.boards}{' '}
        {org.boards === 1 ? 'board' : 'boards'}
      </p>
      <div className="-mx-2.5 flex flex-wrap items-center gap-x-1 sm:ml-[46px]">
        <Link to={to} params={params} search={{ section: 'Members' }} className={action}>
          <Users size={15} /> Members
        </Link>
        {canManage(org.role) && (
          <Link to={to} params={params} search={{ section: 'Invitations' }} className={action}>
            <Inbox size={15} /> Invitations
          </Link>
        )}
        <Link to={to} params={params} className={action}>
          <SettingsIcon size={15} /> General
        </Link>
      </div>
    </div>
  )
}
