import { Link, useLocation, useRouteContext } from '@tanstack/react-router'
import { Popover, PopoverContent, PopoverTrigger } from '@ui-sdk/react/popover'
import { type ReactNode, useRef, useState } from 'react'
import { authClient } from '../client/auth-client'
import { photoTypes } from '../domain/rich-text'
import {
  Bell,
  ChevronDown,
  ChevronRight,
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

const groupTitle = 'mb-1.5 px-2.5 text-[11px] font-semibold uppercase tracking-[0.09em] text-muted'
const navRow =
  'relative flex min-h-10 items-center gap-2.5 rounded-lg px-2.5 text-sm text-muted motion-safe:transition hover:bg-white hover:text-ink hover:shadow-card focus-visible:bg-white focus-visible:text-ink [&:hover_svg]:text-accent data-[current=true]:bg-ink/[0.07] data-[current=true]:before:absolute data-[current=true]:before:left-0 data-[current=true]:before:h-4 data-[current=true]:before:w-0.5 data-[current=true]:before:rounded-full data-[current=true]:before:bg-accent data-[current=true]:font-semibold data-[current=true]:text-ink lg:min-h-9 pointer-coarse:min-h-11'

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
      activeOptions: { exact: true, includeSearch: true },
      onClick: () => setOpen(false),
    }
  }
  const links = (
    <nav aria-label="Settings pages">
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
      <h2 className={`${groupTitle} mt-6`}>Workspace</h2>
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
      <aside className="sticky top-10 hidden lg:block">
        <Link
          to="/"
          aria-label="Return to workspace"
          className="mb-6 inline-flex items-center gap-1.5 py-1 text-lg font-semibold tracking-tight transition-colors hover:text-accent focus-visible:text-accent"
        >
          <ChevronRight className="rotate-180" /> Settings
        </Link>
        {links}
      </aside>
      <div className="mb-5 lg:hidden">
        <Popover open={open} onOpenChange={setOpen}>
          <PopoverTrigger className="flex min-h-10 items-center gap-2 font-medium text-muted hover:text-accent">
            Settings{' '}
            <span aria-hidden="true" className="text-muted/50">
              /
            </span>
            <span className="text-ink">{current}</span>
            <ChevronDown size={14} />
          </PopoverTrigger>
          <PopoverContent
            align="start"
            sideOffset={4}
            collisionPadding={10}
            aria-label="Settings navigation"
            className="z-30 max-h-(--available-height) w-56 overflow-y-auto rounded-2xl border border-line bg-white px-2 py-4 font-account shadow-panel"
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
      className="mx-auto w-full max-w-3xl px-4 pt-3 pb-16 font-account sm:px-8 md:pt-9 lg:grid lg:max-w-[1008px] lg:grid-cols-[12rem_minmax(0,1fr)] lg:items-start lg:gap-12 lg:pt-12"
    >
      <SettingsNavigation canInvite={canInvite} />
      <section className="min-w-0">
        <div className="mb-7 flex flex-wrap items-center justify-between gap-4">
          <h1 className="text-[30px] font-[670] tracking-[-0.03em] leading-tight [font-stretch:105%]">
            {title}
          </h1>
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
  return (
    <div className="space-y-2">
      <div className="flex items-center gap-4 border-b border-line pb-5">
        <Avatar
          name={name}
          image={value}
          square={square}
          className={square ? 'size-20 text-3xl' : 'size-16 sm:size-20 text-2xl'}
        />
        <div className="min-w-0">
          {!square && (
            <p className="mb-1.5 truncate text-lg font-semibold tracking-tight">
              {name.trim() || 'Your profile'}
            </p>
          )}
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
              <ImagePlus />
              {busy ? 'Preparing…' : `Upload ${label}`}
            </Button>
            {value && (
              <Button variant="text" disabled={busy || disabled} onClick={() => onChange(null)}>
                Remove
              </Button>
            )}
          </div>
          <p className="mt-2 text-xs text-muted">JPEG, PNG or WebP up to 10 MB</p>
        </div>
      </div>
      {error}
    </div>
  )
}
