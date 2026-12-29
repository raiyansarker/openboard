import { Link, useRouteContext } from '@tanstack/react-router'
import { Popover, PopoverContent, PopoverTrigger } from '@ui-sdk/react/popover'
import { useState } from 'react'
import { twMerge } from 'tailwind-merge'
import { authClient } from '../client/auth-client'
import { Check, ChevronDown, LogOut, Plus, Sliders, UserIcon, Users } from './icons'
import { useOperation } from './primitives'
import { useAccountNavigation } from './settings-draft'
import { Switcher } from './switcher'

type User = Pick<typeof authClient.$Infer.Session.user, 'name' | 'image' | 'email'>
const popover =
  'popup-surface z-40 max-h-(--available-height) overflow-y-auto rounded-[18px] border border-line bg-white p-1.5 font-account shadow-panel'
const row =
  'flex w-full items-center gap-2.5 rounded-[11px] px-2.5 py-2 pointer-coarse:min-h-10 text-[13px] font-medium hover:bg-soft focus-visible:bg-soft'
// Rows inside the expanded switcher use the app's list-row radius; the
// island's 30px corners belong to its surface, not to the rows inside it.
const menuRow = twMerge(row, 'rounded-full')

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
  '/settings/profile': 'My profile',
  '/settings': 'Settings',
  '/settings/organizations': 'Organizations',
  '/settings/organizations/new': 'Create organization',
}

export function WorkspaceMenus({ path }: { path: string }) {
  const page =
    workspacePages[path] ?? (path.startsWith('/b/') ? 'Board settings' : 'Organization settings')
  const { organizationId, navigation } = useRouteContext({ from: '__root__' })
  const { data } = authClient.useSession()
  if (!navigation) return null
  return (
    <>
      <div className="col-start-2 justify-self-center">
        <OrganizationMenu activeId={organizationId} initial={navigation.organization} page={page} />
      </div>
      <div className="justify-self-end">
        <AccountMenu user={data?.user ?? navigation.account} />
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
        <Link className={row} to="/settings/profile" onClick={() => setOpen(false)}>
          <UserIcon />
          My profile
        </Link>
        <Link className={row} to="/settings" onClick={() => setOpen(false)}>
          <Sliders />
          Settings
        </Link>
        <button
          className={twMerge(
            row,
            'text-danger hover:bg-rose-50 hover:text-danger focus-visible:bg-rose-50 focus-visible:text-danger',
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
      </PopoverContent>
    </Popover>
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
      <div className="pb-1 pl-[18px] pr-2 pt-1">
        <p className="pb-2 text-xs font-semibold text-muted">Organizations</p>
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
                className={twMerge(menuRow, 'min-w-0 h-10 flex-1 py-0 aria-pressed:bg-white/10')}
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
                  <span className="block truncate text-[13px]/[17px]">{org.name}</span>
                  <span className="block truncate text-[11px]/4 font-normal text-muted">
                    @{org.slug}
                  </span>
                </span>
                {org.id === activeId && <Check className="text-accent" strokeWidth={2} />}
              </button>
              <Link
                to="/settings/organization"
                search={{ org: org.id === activeId ? undefined : org.id }}
                onClick={() => setOpen(false)}
                aria-label={`Settings for ${org.name}`}
                title="Organization settings"
                className="grid size-10 shrink-0 place-items-center rounded-full text-muted hover:bg-soft hover:text-ink"
              >
                <Sliders size={17} />
              </Link>
            </div>
          ))
        )}
        {error}
        <div className="mt-1 border-t border-line pt-1">
          {/* Stop at the organization rows' rail so every hover band shares
              the same right edge, clear of the settings button column. */}
          <div className="pr-11">
            {active && (
              <Link
                className={menuRow}
                to="/settings/organization"
                search={{ section: 'Members' }}
                onClick={() => setOpen(false)}
              >
                <Users /> Members of <span className="truncate -ml-1.5">{active.name}</span>
              </Link>
            )}
            <Link className={menuRow} to="/settings/organizations" onClick={() => setOpen(false)}>
              <Sliders />
              Manage organizations
            </Link>
            <Link
              className={menuRow}
              to="/settings/organizations/new"
              onClick={() => setOpen(false)}
            >
              <Plus />
              Create organization
            </Link>
          </div>
        </div>
      </div>
    </Switcher>
  )
}
