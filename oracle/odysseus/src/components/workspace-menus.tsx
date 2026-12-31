import { Link, useRouteContext } from '@tanstack/react-router'
import { type ComponentProps, useState } from 'react'
import { twMerge } from 'tailwind-merge'
import { authClient } from '../client/auth-client'
import { Check, LogOut, Plus, SettingsIcon, Sliders, UserIcon, Users } from './icons'
import { useOperation } from './primitives'
import { useAccountNavigation } from './settings-draft'
import { Switcher } from './switcher'

type User = Pick<typeof authClient.$Infer.Session.user, 'name' | 'image'>
const menuRow =
  'flex min-h-10 w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-[13px] font-medium hover:bg-soft focus-visible:bg-soft'

export function Avatar({
  name,
  image,
  className,
  square = false,
  ...rest
}: {
  name: string
  image?: string | null
  className?: string
  square?: boolean
} & Omit<ComponentProps<'span'>, 'className' | 'children'>) {
  const [broken, setBroken] = useState<string>()
  return (
    <span
      {...rest}
      aria-hidden="true"
      className={twMerge(
        'grid size-8 shrink-0 place-items-center overflow-hidden font-semibold',
        square ? 'rounded-full bg-violet-100 text-accent' : 'rounded-full bg-accent text-white',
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

const workspacePages: Record<string, string> = {
  '/': 'Boards',
  '/work': 'My work',
  '/settings/agents': 'Connected agents',
  '/settings/notifications': 'Notifications',
  '/settings/profile': 'My profile',
  '/settings': 'Settings',
  '/settings/organizations': 'Organizations',
  '/settings/organizations/new': 'Create organization',
}

export function WorkspaceMenus({ path }: { path: string }) {
  const page =
    workspacePages[path] ??
    (path.endsWith('/archive')
      ? 'Archived cards'
      : path.startsWith('/b/')
        ? 'Board settings'
        : 'Organization settings')
  const { organizationId, navigation } = useRouteContext({ from: '__root__' })
  const { data } = authClient.useSession()
  if (!navigation) return null
  return (
    <>
      <div className="col-start-2 justify-self-center">
        <OrganizationMenu activeId={organizationId} initial={navigation.organization} page={page} />
      </div>
      <div className="flex items-center justify-self-end gap-2">
        <AccountMenu user={data?.user ?? navigation.account} />
      </div>
    </>
  )
}

const accountRow = twMerge(menuRow, 'min-h-9 gap-2 py-1.5 pointer-coarse:min-h-10')

function AccountMenu({ user }: { user: User }) {
  const navigateAccount = useAccountNavigation()
  const [open, setOpen] = useState(false)
  const { busy, run, error } = useOperation()
  return (
    <Switcher
      variant="account"
      open={open}
      onChange={setOpen}
      label="Account"
      title={
        <>
          <Avatar name={user.name} image={user.image} className="size-6 text-xs" />
          <span className="hidden max-w-[min(8rem,calc(50vw-16.5rem))] truncate sm:block">
            {user.name}
          </span>
        </>
      }
    >
      <div aria-hidden="true" className="mx-2.5 mb-0.5 h-px shrink-0 bg-line" />
      <Link className={accountRow} to="/settings/profile" onClick={() => setOpen(false)}>
        <UserIcon />
        My profile
      </Link>
      <Link className={accountRow} to="/settings" onClick={() => setOpen(false)}>
        <SettingsIcon />
        Settings
      </Link>
      <button
        className={twMerge(
          accountRow,
          'rounded-b-[18px] text-danger hover:bg-rose-400/10 focus-visible:bg-rose-400/10',
        )}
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
    </Switcher>
  )
}

function OrganizationMenu({
  activeId,
  initial,
  page,
}: {
  activeId?: string | null
  initial: { name: string; logo: string | null }
  page: string
}) {
  const navigateAccount = useAccountNavigation()
  const [open, setOpen] = useState(false)
  const {
    data: organizations,
    isPending,
    error: listError,
    refetch,
  } = authClient.useListOrganizations()
  const active = organizations ? organizations.find((org) => org.id === activeId) : initial
  const label =
    active?.name ?? (organizations?.length === 0 ? 'Organizations' : 'Select organization')
  const { run, error, busy } = useOperation()
  return (
    <Switcher
      variant={page === 'Boards' ? 'home' : 'organization'}
      open={open}
      onChange={setOpen}
      label={`Switch organization, ${label}`}
      title={
        <>
          {active?.logo ? (
            <Avatar
              square
              name={active.name}
              image={active.logo}
              className="size-6 -ml-0.5 sm:-ml-1"
            />
          ) : (
            <Users size={17} />
          )}
          <span className="truncate">{label}</span>
          <span aria-hidden="true" className="hidden text-white/40 sm:inline">
            /
          </span>
          <span key={page} className="workspace-arrival hidden shrink-0 text-white/80 sm:inline">
            {page}
          </span>
        </>
      }
    >
      <div className="flex shrink-0 flex-col gap-1 px-2 pt-2 pb-1">
        <h2 className="px-2.5 py-2 text-xs font-semibold text-muted">Organizations</h2>
        {isPending ? (
          <p className="p-3 text-muted">Loading…</p>
        ) : listError ? (
          <button type="button" className={menuRow} onClick={() => void refetch()}>
            Couldn’t load organizations. Retry
          </button>
        ) : (
          organizations?.map((org) => (
            <div key={org.id} className="flex items-center gap-1">
              <button
                type="button"
                disabled={busy}
                className={twMerge(menuRow, 'min-w-0 flex-1 gap-2 p-2 aria-pressed:bg-white/12')}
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
                <Avatar
                  name={org.name}
                  image={org.logo}
                  square
                  className="size-6 text-xs text-violet-800"
                />
                <span className="min-w-0 flex-1 truncate text-left">{org.name}</span>
                {org.id === activeId && <Check className="text-accent" size={14} />}
              </button>
              <Link
                to="/settings/organization"
                search={{ org: org.id === activeId ? undefined : org.id }}
                onClick={() => setOpen(false)}
                aria-label={`Settings for ${org.name}`}
                title="Organization settings"
                className="grid size-10 shrink-0 place-items-center rounded-xl text-muted hover:bg-soft hover:text-ink focus-visible:bg-soft"
              >
                <Sliders size={17} />
              </Link>
            </div>
          ))
        )}
        {error}
        <div className="mt-1 border-t border-line pt-1.5">
          {active && (
            <Link
              className={menuRow}
              to="/settings/organization"
              search={{ section: 'Members' }}
              onClick={() => setOpen(false)}
            >
              <Users />
              <span className="truncate">Members of {active.name}</span>
            </Link>
          )}
          <Link className={menuRow} to="/settings/organizations" onClick={() => setOpen(false)}>
            <Sliders />
            Manage organizations
          </Link>
          <Link
            className={twMerge(menuRow, 'rounded-b-[18px]')}
            to="/settings/organizations/new"
            onClick={() => setOpen(false)}
          >
            <Plus />
            Create organization
          </Link>
        </div>
      </div>
    </Switcher>
  )
}
