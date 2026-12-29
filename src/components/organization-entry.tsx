import { Link } from '@tanstack/react-router'
import { useEffect, useState } from 'react'
import { authClient } from '../client/auth-client'
import type { organizationDirectory } from '../server/queries'
import { ArrowRight, SettingsIcon } from './icons'
import { useOperation } from './primitives'
import { useAccountNavigation } from './settings-draft'
import { Button } from './ui'
import { Avatar } from './workspace-menus'

export function useOrganizationRole(id?: string | null) {
  const [role, setRole] = useState<string>()
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    if (!id) return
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
        className="group rounded-full"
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
        {busy ? 'Switching…' : 'Switch'}{' '}
        <ArrowRight
          size={15}
          className="motion-safe:transition-transform motion-safe:group-hover:translate-x-0.5"
        />
      </Button>
      {error}
    </div>
  )
}

type Summary = Awaited<ReturnType<typeof organizationDirectory>>[number]
export function OrganizationEntry({ org, active }: { org: Summary; active: boolean }) {
  return (
    <div className="relative -mx-3 flex flex-wrap items-center gap-x-4 gap-y-2 rounded-2xl px-3 py-3 motion-safe:transition has-[a:hover]:bg-white has-[a:hover]:shadow-card has-[a:focus-visible]:bg-white sm:flex-nowrap">
      <div className="flex w-full min-w-0 items-start gap-3 sm:flex-1">
        <Avatar square name={org.name} image={org.logo} className="size-11 rounded-xl text-lg" />
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <strong className="truncate text-base font-semibold" title={org.name}>
              {org.name}
            </strong>
            {active && (
              <span className="inline-flex shrink-0 items-center gap-1.5 text-xs font-medium text-accent">
                <span className="size-1.5 rounded-full bg-accent" />
                Active
              </span>
            )}
          </div>
          <p className="truncate text-[13px] text-muted">@{org.slug}</p>
          <p className="mt-1 text-[13px] text-muted">
            <span className="font-medium capitalize text-ink">{org.role}</span> · {org.members}{' '}
            {org.members === 1 ? 'member' : 'members'} · {org.boards}{' '}
            {org.boards === 1 ? 'board' : 'boards'}
          </p>
        </div>
      </div>
      <div className="ml-14 flex flex-wrap items-center gap-2 sm:ml-0">
        <Link
          to="/settings/organization"
          search={{ org: active ? undefined : org.id }}
          className="inline-flex min-h-10 items-center gap-1.5 rounded-full px-2.5 text-[13px] font-semibold text-muted transition-colors before:absolute before:inset-0 before:rounded-2xl hover:bg-accent/10 hover:text-accent focus-visible:text-accent"
          aria-label={`Settings for ${org.name}`}
        >
          <SettingsIcon size={15} /> Settings
        </Link>
        {!active && (
          <div className="relative">
            <OpenOrganization id={org.id} name={org.name} />
          </div>
        )}
      </div>
    </div>
  )
}
