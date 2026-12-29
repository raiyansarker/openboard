import { Link, useRouteContext } from '@tanstack/react-router'
import { Popover, PopoverContent, PopoverTrigger } from '@ui-sdk/react/popover'
import { useState } from 'react'
import { twMerge } from 'tailwind-merge'
import { authClient } from '../client/auth-client'
import { ArrowLeft, Check, ChevronDown, LogOut, Plus, SettingsIcon, UserIcon, Users } from './icons'
import { useOperation } from './primitives'
import { useAccountNavigation } from './settings-draft'
import { Switcher } from './switcher'
import { buttonStyle } from './ui'

type User = typeof authClient.$Infer.Session.user
const popover =
  'popup-surface z-40 max-h-(--available-height) overflow-y-auto rounded-[18px] border border-line bg-white p-1.5 font-account shadow-panel'
const row =
  'flex w-full items-center gap-2.5 rounded-[11px] px-2.5 py-2 pointer-coarse:min-h-10 text-[13px] font-medium hover:bg-soft focus-visible:bg-soft'

export function Avatar({
  name,
  image,
  className,
  square = false,
}: {
  name: string
  image?: string | null
  className?: string
  square?: boolean
}) {
  const [broken, setBroken] = useState<string>()
  return (
    <span
      aria-hidden="true"
      className={twMerge(
        'grid size-8 shrink-0 place-items-center overflow-hidden font-semibold',
        square ? 'rounded-[9px] bg-violet-100 text-accent' : 'rounded-full bg-accent text-white',
        className,
      )}
    >
      {image && image !== broken ? (
        <img
          alt=""
          src={image}
          referrerPolicy="no-referrer"
          className="size-full object-cover"
          onError={() => setBroken(image)}
        />
      ) : (
        name.trim().slice(0, 1).toUpperCase() || <Users />
      )}
    </span>
  )
}

export function WorkspaceHeader() {
  return (
    <header className="grid h-16 grid-cols-[1fr_auto_1fr] items-center px-3.5 md:h-19 md:px-5">
      <Link
        to="/"
        aria-label="Back to boards"
        className={buttonStyle('primary', 'w-fit rounded-full shadow-float')}
      >
        <ArrowLeft />
        <span className="hidden sm:inline">Boards</span>
      </Link>
      <WorkspaceMenus />
    </header>
  )
}

export function WorkspaceMenus() {
  const { organizationId } = useRouteContext({ from: '__root__' })
  const { data, isPending } = authClient.useSession()
  return (
    <>
      <div className="col-start-2 justify-self-center">
        {data ? (
          <OrganizationMenu activeId={organizationId} />
        ) : (
          <span className="flex h-10 items-center rounded-full bg-charcoal px-5 font-semibold text-white shadow-float">
            OpenBoard
          </span>
        )}
      </div>
      <div className="justify-self-end">
        {data ? (
          <AccountMenu user={data.user} />
        ) : (
          !isPending && (
            <div className="flex items-center gap-4">
              <Link to="/login" className="hidden text-sm font-medium hover:underline sm:block">
                Sign up
              </Link>
              <Link to="/login" className={buttonStyle('primary', 'rounded-full shadow-float')}>
                Sign in
              </Link>
            </div>
          )
        )}
      </div>
    </>
  )
}

function AccountMenu({ user }: { user: User }) {
  const navigateAccount = useAccountNavigation()
  const [open, setOpen] = useState(false)
  const { busy, run, error } = useOperation()
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        aria-label="Account"
        className="flex items-center gap-2 rounded-full bg-white p-1 shadow-float ring-1 ring-ink/10 hover:ring-ink/25 sm:pr-3"
      >
        <Avatar name={user.name} image={user.image} />
        <span className="hidden max-w-[min(8rem,calc(28vw-6rem))] truncate font-medium sm:block">
          {user.name}
        </span>
        <ChevronDown className="hidden sm:block" />
      </PopoverTrigger>
      <PopoverContent
        aria-label="Account options"
        side="bottom"
        align="end"
        sideOffset={9}
        collisionPadding={12}
        className={`${popover} w-[min(15rem,92vw)]`}
      >
        <div className="mx-1 mb-1 flex items-center gap-2.5 border-b border-line px-1.5 py-2">
          <Avatar name={user.name} image={user.image} className="size-8" />
          <div className="min-w-0">
            <p className="truncate font-semibold">{user.name}</p>
            <p className="truncate text-xs text-muted">{user.email}</p>
          </div>
        </div>
        <Link className={row} to="/profile" onClick={() => setOpen(false)}>
          <UserIcon />
          My profile
        </Link>
        <Link className={row} to="/settings" onClick={() => setOpen(false)}>
          <SettingsIcon />
          Settings
        </Link>
        <button
          className={row}
          type="button"
          disabled={busy}
          onClick={() =>
            void run(() =>
              navigateAccount(async () => {
                const result = await authClient.signOut()
                if (result.error) throw new Error('Couldn’t sign out. Try again.')
              }, '/login'),
            )
          }
        >
          <LogOut />
          {busy ? 'Signing out…' : 'Sign out'}
        </button>
        {error}
      </PopoverContent>
    </Popover>
  )
}

function OrganizationMenu({ activeId }: { activeId?: string | null }) {
  const navigateAccount = useAccountNavigation()
  const [open, setOpen] = useState(false)
  const {
    data: organizations,
    isPending,
    error: listError,
    refetch,
  } = authClient.useListOrganizations()
  const active = organizations?.find((org) => org.id === activeId)
  const label =
    active?.name ?? (organizations?.length === 0 ? 'Organizations' : 'Select organization')
  const { run, error, busy } = useOperation()
  return (
    <Switcher
      open={open}
      onChange={setOpen}
      label={`Switch organization, ${label}`}
      title={
        <>
          {active?.logo ? (
            <Avatar square name={active.name} image={active.logo} className="size-6 rounded-md" />
          ) : (
            <Users size={17} />
          )}
          <span className="truncate">{label}</span>
        </>
      }
    >
      <div className="px-2 pb-1 pt-1">
        <p className="px-3 pb-2 text-xs font-semibold text-muted">Organizations</p>
        {isPending ? (
          <p className="p-3 text-muted">Loading…</p>
        ) : listError ? (
          <button type="button" className={row} onClick={() => void refetch()}>
            Couldn’t load organizations. Retry
          </button>
        ) : (
          organizations?.map((org) => (
            <div key={org.id} className="flex items-center gap-1">
              <button
                type="button"
                disabled={busy}
                className={twMerge(row, 'min-w-0 flex-1 py-2 aria-pressed:bg-white/10')}
                aria-pressed={org.id === activeId}
                onClick={() =>
                  void run(async () => {
                    if (org.id !== activeId) {
                      await navigateAccount(async () => {
                        const result = await authClient.organization.setActive({
                          organizationId: org.id,
                        })
                        if (result.error)
                          throw new Error('Couldn’t switch organizations. Try again.')
                      })
                    }
                    setOpen(false)
                  })
                }
              >
                <Avatar name={org.name} image={org.logo} square className="text-violet-800" />
                <span className="min-w-0 flex-1 text-left">
                  <span className="block truncate">{org.name}</span>
                  <span className="block truncate text-xs font-normal text-muted">@{org.slug}</span>
                </span>
                {org.id === activeId && <Check className="text-accent" strokeWidth={2} />}
              </button>
              <Link
                to="/organizations/$organizationId/settings"
                params={{ organizationId: org.id }}
                onClick={() => setOpen(false)}
                aria-label={`Settings for ${org.name}`}
                title="Organization settings"
                className="grid size-10 shrink-0 place-items-center rounded-xl text-muted hover:bg-soft hover:text-ink"
              >
                <SettingsIcon size={17} />
              </Link>
            </div>
          ))
        )}
        {error}
        <div className="mt-1 border-t border-line pt-1">
          {active && (
            <Link
              className={row}
              to="/organizations/$organizationId/settings"
              params={{ organizationId: active.id }}
              search={{ section: 'Members' }}
              onClick={() => setOpen(false)}
            >
              <Users /> Members of <span className="truncate -ml-1.5">{active.name}</span>
            </Link>
          )}
          <Link className={row} to="/organizations" onClick={() => setOpen(false)}>
            <SettingsIcon />
            Manage organizations
          </Link>
          <Link className={row} to="/organizations/new" onClick={() => setOpen(false)}>
            <Plus />
            Create organization
          </Link>
        </div>
      </div>
    </Switcher>
  )
}
