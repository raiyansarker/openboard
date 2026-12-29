import { Link, useLocation } from '@tanstack/react-router'
import { type ReactNode, useRef } from 'react'
import { authClient } from '../client/auth-client'
import { photoTypes } from '../domain/rich-text'
import { ImagePlus, SettingsIcon, UserIcon, Users } from './icons'
import { useOperation } from './primitives'
import { SettingsGuard } from './settings-draft'
import { Button } from './ui'
import { Avatar, WorkspaceHeader } from './workspace-menus'

const sections = [
  { to: '/settings', label: 'Overview', icon: SettingsIcon },
  { to: '/profile', label: 'My profile', icon: UserIcon },
  { to: '/organizations', label: 'Organizations', icon: Users },
] as const

export function SettingsPage({
  title,
  children,
  wide = false,
  action,
}: {
  title: string
  children: ReactNode
  wide?: boolean
  action?: ReactNode
}) {
  const path = useLocation({ select: (location) => location.pathname })
  const { data, isPending, error, refetch } = authClient.useSession()
  return (
    <SettingsGuard>
      <div className="min-h-dvh font-account">
        <WorkspaceHeader />
        <main
          className={`mx-auto px-3 pt-4 pb-12 sm:px-6 md:pt-10 ${wide ? 'max-w-[980px]' : 'max-w-[900px]'}`}
        >
          <div className="grid items-start gap-3 md:grid-cols-[12rem_minmax(0,1fr)] md:gap-6">
            <aside className="rounded-full bg-white/75 p-1 shadow-card md:sticky md:top-6 md:rounded-none md:bg-transparent md:p-0 md:shadow-none">
              <div className="mx-2 mb-5 mt-3 hidden items-center gap-2.5 md:flex">
                <span className="grid size-8 place-items-center rounded-[10px] bg-charcoal shadow-card">
                  <img alt="" src="/mark.svg" width="19" />
                </span>
                <span className="font-display text-base font-bold tracking-tight">OpenBoard</span>
              </div>
              <nav aria-label="Settings pages" className="flex gap-1 md:flex-col">
                {sections.map(({ to, label, icon: Icon }) => (
                  <Link
                    key={to}
                    to={to}
                    aria-current={path.startsWith(to) ? 'page' : undefined}
                    data-current={path.startsWith(to)}
                    className="flex min-h-10 flex-1 items-center justify-center gap-2 rounded-full px-1 text-xs font-medium text-muted transition-colors hover:bg-white/70 hover:text-ink data-[current=true]:bg-white data-[current=true]:font-semibold data-[current=true]:text-ink data-[current=true]:shadow-card sm:text-[13px] md:justify-start md:gap-3 md:px-3 data-[current=true]:[&_svg]:text-accent"
                  >
                    <Icon className="hidden min-[410px]:block" />
                    {label}
                  </Link>
                ))}
              </nav>
            </aside>
            <section className="min-w-0 rounded-[24px] border border-ink/10 bg-white p-4 shadow-float sm:p-7">
              <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
                <h1 className="text-2xl font-[670] tracking-tight">{title}</h1>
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
          </div>
        </main>
      </div>
    </SettingsGuard>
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
          className={
            square
              ? 'size-20 rounded-2xl text-3xl'
              : 'size-16 sm:size-19 text-2xl ring-4 ring-white shadow-float'
          }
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
