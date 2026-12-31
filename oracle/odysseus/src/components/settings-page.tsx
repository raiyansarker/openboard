import { Link, useLocation, useRouteContext } from '@tanstack/react-router'
import { Popover, PopoverContent, PopoverTrigger } from '@ui-sdk/react/popover'
import { type ReactNode, useRef, useState } from 'react'
import { authClient } from '../client/auth-client'
import { photoTypes } from '../domain/rich-text'
import {
  ArrowLeft,
  Bell,
  ChevronDown,
  Folder,
  ImagePlus,
  Inbox,
  SettingsIcon,
  Shapes,
  Sparkles,
  UserIcon,
  Users,
} from './icons'
import { useOrganizationRole } from './organization-entry'
import { useOperation } from './primitives'
import { Button } from './ui'
import { Avatar } from './workspace-menus'

const groupTitle = 'mb-1 px-3 text-xs font-medium text-stone-300'
const navRow =
  'flex min-h-10 items-center gap-3 rounded-xl px-3 text-sm font-[510] text-stone-200 transition-colors hover:bg-white/10 hover:text-white focus-visible:outline-violet-200 aria-[current=page]:bg-white/15 aria-[current=page]:font-semibold aria-[current=page]:text-white aria-[current=page]:[&>svg]:text-violet-200 pointer-coarse:min-h-11 [&>svg]:size-[17px]'

export function organizationSection(requested: unknown, canInvite: boolean) {
  return requested === 'Members' || (requested === 'Invitations' && canInvite)
    ? requested
    : 'General'
}

function SettingsNavigation({ canInvite }: { canInvite?: boolean }) {
  const { organizationId } = useRouteContext({ from: '__root__' })
  const active = useOrganizationRole(canInvite === undefined ? organizationId : undefined)
  const showInvitations = canInvite ?? active.canInvite
  const { pathname, search } = useLocation()
  const [open, setOpen] = useState(false)
  const organization = pathname === '/settings/organization'
  const org = organization ? search.org : undefined
  const current = organization
    ? organizationSection(search.section, showInvitations)
    : pathname === '/settings/agents'
      ? 'Connected agents'
      : pathname === '/settings/notifications'
        ? 'Notifications'
        : pathname === '/settings/profile'
          ? 'My profile'
          : pathname === '/settings'
            ? 'Overview'
            : 'Organizations'
  function row(label: string) {
    const selected = current === label
    return {
      className: navRow,
      'data-current': selected,
      'aria-current': selected ? ('page' as const) : undefined,
      preload: 'intent' as const,
      activeOptions: { exact: true, includeSearch: true },
      onClick: () => setOpen(false),
    }
  }
  const links = (
    <nav className="space-y-0.5" aria-label="Settings pages">
      <h2 className={groupTitle}>Account</h2>
      <Link to="/settings" {...row('Overview')}>
        <Shapes />
        Overview
      </Link>
      <Link to="/settings/profile" {...row('My profile')}>
        <UserIcon />
        My profile
      </Link>
      <Link to="/settings/notifications" {...row('Notifications')}>
        <Bell /> Notifications
      </Link>
      <Link to="/settings/agents" {...row('Connected agents')}>
        <Sparkles /> Connected agents
      </Link>
      <Link to="/settings/organizations" {...row('Organizations')}>
        <Folder />
        Organizations
      </Link>
      <h2 className={`${groupTitle} mt-4 border-t border-white/10 pt-4`}>Workspace</h2>
      <Link to="/settings/organization" search={{ org }} {...row('General')}>
        <SettingsIcon />
        General
      </Link>
      <Link to="/settings/organization" search={{ org, section: 'Members' }} {...row('Members')}>
        <Users />
        Members
      </Link>
      {showInvitations && (
        <Link
          to="/settings/organization"
          search={{ org, section: 'Invitations' }}
          {...row('Invitations')}
        >
          <Inbox /> Invitations
        </Link>
      )}
    </nav>
  )
  return (
    <>
      <aside className="sticky top-5 hidden max-h-[calc(100dvh-2.5rem)] overflow-y-auto rounded-[24px] bg-charcoal/95 p-2.5 pb-3 shadow-panel ring-1 ring-inset ring-white/10 backdrop-blur-xl [color-scheme:dark] [scrollbar-width:thin] lg:block">
        <Link
          to="/"
          aria-label="Return to workspace"
          className="mb-4 flex min-h-10 items-center gap-2 rounded-xl px-3 text-[14px] font-semibold text-white hover:bg-white/10 focus-visible:outline-violet-200"
        >
          <ArrowLeft size={17} /> Back to boards
        </Link>
        {links}
      </aside>
      <div className="mb-3 flex items-center justify-between gap-3 lg:hidden">
        <Link
          to="/"
          aria-label="Return to workspace"
          className="grid size-10 shrink-0 place-items-center rounded-full bg-white text-charcoal shadow-card ring-1 ring-ink/5 hover:bg-soft"
        >
          <ArrowLeft size={18} />
        </Link>
        <Popover open={open} onOpenChange={setOpen}>
          <PopoverTrigger className="flex min-h-10 min-w-0 items-center gap-2 rounded-full bg-charcoal px-4 text-[13px] font-medium text-stone-300 shadow-card hover:bg-ink">
            Settings{' '}
            <span aria-hidden="true" className="text-white/30">
              /
            </span>
            <span className="truncate font-semibold text-white">{current}</span>
            <ChevronDown size={14} />
          </PopoverTrigger>
          <PopoverContent
            align="end"
            sideOffset={8}
            collisionPadding={10}
            aria-label="Settings navigation"
            className="popup-surface z-40 max-h-(--available-height) w-60 overflow-y-auto overscroll-contain rounded-[22px] bg-charcoal/95 px-2.5 py-4 font-account shadow-panel ring-1 ring-inset ring-white/10 backdrop-blur-xl [color-scheme:dark] [scrollbar-width:thin]"
          >
            {links}
          </PopoverContent>
        </Popover>
      </div>
    </>
  )
}

export function SettingsPage({
  title,
  children,
  action,
  canInvite,
}: {
  title: string
  children: ReactNode
  action?: ReactNode
  canInvite?: boolean
}) {
  const { data, isPending, error, refetch } = authClient.useSession()
  return (
    <main
      data-settings-page
      className="mx-auto w-full max-w-3xl px-3 pt-2 pb-[calc(6rem+env(safe-area-inset-bottom))] font-account sm:px-6 md:pt-6 lg:grid lg:max-w-[1040px] lg:grid-cols-[14rem_minmax(0,1fr)] lg:items-start lg:gap-6 lg:pt-10"
    >
      <SettingsNavigation canInvite={canInvite} />
      <section key={title} className="min-w-0 px-1 pt-3 sm:px-5">
        <div className="mb-5 flex flex-wrap items-center justify-between gap-x-4 gap-y-3 sm:mb-6">
          <h1 className="page-title">{title}</h1>
          {data && action}
        </div>
        {data ? (
          children
        ) : isPending ? (
          <p role="status">Loading…</p>
        ) : error ? (
          <Button variant="secondary" onClick={() => void refetch()}>
            Retry loading account
          </Button>
        ) : (
          <Link to="/login" className="font-medium text-accent">
            Sign in to continue
          </Link>
        )}
      </section>
    </main>
  )
}

// Keep only a small square thumbnail in Better Auth's image or logo field.
async function thumbnail(file: File) {
  if (!photoTypes.some((type) => type === file.type) || file.size > 10 * 1024 * 1024)
    throw new Error('Choose a JPEG, PNG or WebP file up to 10 MB.')
  const image = await createImageBitmap(file).catch(() => null)
  if (!image) throw new Error('Couldn’t open this image. Try another file.')
  try {
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = 192
    const ctx = canvas.getContext('2d')
    if (!ctx) throw new Error('Couldn’t resize this image.')
    const side = Math.min(image.width, image.height)
    ctx.drawImage(
      image,
      (image.width - side) / 2,
      (image.height - side) / 2,
      side,
      side,
      0,
      0,
      192,
      192,
    )
    const url = canvas.toDataURL('image/webp', 0.85)
    if (url.length > 65536) throw new Error('Choose a smaller image.')
    return url
  } finally {
    image.close()
  }
}

export function ProfileCover() {
  return (
    <div className="h-28 w-full rounded-2xl bg-[url('/covers/summit.svg')] bg-cover bg-center sm:h-36" />
  )
}

export function PhotoField({
  name,
  value,
  onChange,
  onPreparing,
  square = false,
  disabled,
}: {
  name: string
  value?: string | null
  onChange: (value: string | null) => void
  onPreparing: (preparing: boolean) => void
  square?: boolean
  disabled: boolean
}) {
  const input = useRef<HTMLInputElement>(null)
  const { busy, error, run } = useOperation()
  const label = square ? 'logo' : 'photo'
  const avatar = (
    <Avatar
      name={name}
      image={value}
      square={square}
      className={
        square
          ? 'size-14 text-xl shadow-card ring-4 ring-white sm:size-20 sm:text-2xl'
          : 'size-[72px] text-2xl shadow-card ring-4 ring-white sm:size-20'
      }
    />
  )
  return (
    <div className="space-y-2">
      {!square && <ProfileCover />}
      <div
        className={
          square
            ? 'flex items-center gap-4 rounded-2xl bg-soft p-3 sm:gap-5 sm:p-5'
            : 'flex items-start gap-3 px-3 sm:gap-4 sm:px-5'
        }
      >
        {square ? (
          avatar
        ) : (
          <button
            type="button"
            aria-label="Change profile photo"
            className="group relative -mt-11 shrink-0 rounded-full bg-white focus-visible:outline-offset-4 sm:-mt-12"
            disabled={busy || disabled}
            onClick={() => input.current?.click()}
          >
            {avatar}
            <span className="absolute -right-1 bottom-0 grid size-6 place-items-center rounded-full bg-charcoal text-white ring-2 ring-white transition-colors group-hover:bg-ink sm:size-7">
              <ImagePlus size={15} />
            </span>
          </button>
        )}
        <div
          className={
            square
              ? 'min-w-0 space-y-2'
              : 'grid min-w-0 flex-1 items-center gap-x-3 gap-y-2 sm:grid-cols-[minmax(0,1fr)_auto]'
          }
        >
          <div className="min-w-0">
            <p className="truncate text-base font-semibold tracking-tight">
              {square ? 'Organization logo' : name.trim() || 'Your profile'}
            </p>
            <p className="mt-1 text-xs text-muted">JPEG, PNG or WebP up to 10&nbsp;MB</p>
          </div>
          <div className="flex flex-wrap items-center gap-2.5">
            <input
              ref={input}
              type="file"
              hidden
              aria-label={`Choose ${label}`}
              disabled={busy || disabled}
              accept={photoTypes.join(',')}
              onChange={(e) => {
                const file = e.target.files?.[0]
                e.target.value = ''
                if (!file) return
                onPreparing(true)
                void run(async () => onChange(await thumbnail(file))).finally(() =>
                  onPreparing(false),
                )
              }}
            />
            <Button
              variant="secondary"
              disabled={busy || disabled}
              onClick={() => input.current?.click()}
            >
              {square && <ImagePlus />}
              {busy ? 'Preparing…' : `Upload ${label}`}
            </Button>
            {value && (
              <Button variant="text" disabled={busy || disabled} onClick={() => onChange(null)}>
                Remove
              </Button>
            )}
          </div>
        </div>
      </div>
      {error}
    </div>
  )
}
