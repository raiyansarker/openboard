import { Link, useNavigate } from '@tanstack/react-router'
import { useState } from 'react'
import { authClient } from '../client/auth-client'
import { ArrowRight } from './icons'
import { handlePattern, OrganizationFields } from './organization-fields'
import { useOperation } from './primitives'
import { useSettingsDraft } from './settings-draft'
import { Button, PanelForm } from './ui'
import { Avatar } from './workspace-menus'

function OrganizationPreview({ name, slug }: { name: string; slug: string }) {
  return (
    <div
      aria-hidden="true"
      className="relative mx-auto flex w-full max-w-64 flex-col items-center justify-center py-2 sm:order-last"
    >
      <div className="relative h-24 w-48 sm:h-32 sm:w-60">
        {['summit', 'tide', 'bloom'].map((cover, index) => (
          <div
            key={cover}
            className={`absolute w-[58%] rounded-[15px] border border-ink/10 bg-white p-1.5 shadow-float ${index === 0 ? 'left-0 top-4 -rotate-[15deg]' : index === 1 ? 'right-0 top-3 rotate-[14deg]' : 'left-[21%] top-0 -rotate-2'}`}
          >
            <img
              alt=""
              src={`/covers/${cover}.svg`}
              className="aspect-[1.9] w-full rounded-[10px] object-cover"
            />
            <div className="my-1.5 ml-1 h-1 w-1/2 rounded-full bg-ink/15" />
          </div>
        ))}
        <Avatar
          square
          name={name.trim()}
          className="absolute bottom-0 left-1/2 size-12 -translate-x-1/2 rounded-2xl bg-charcoal text-xl text-white shadow-float ring-4 ring-ground sm:size-14"
        />
      </div>
      <p className="mt-3 max-w-full truncate text-lg font-semibold tracking-tight">
        {name.trim() || 'Your organization'}
      </p>
      <p className="max-w-full truncate text-[13px] text-muted">@{slug || 'handle'}</p>
    </div>
  )
}

export function CreateOrganizationForm({ first = false }: { first?: boolean }) {
  const navigate = useNavigate()
  const [name, setName] = useState('')
  const [handle, setHandle] = useState<string>()
  const slug =
    handle ??
    name
      .toLowerCase()
      .normalize('NFKD')
      .replace(/\p{M}/gu, '')
      .replace(/[^a-z0-9]+/g, '-')
      .slice(0, 48)
      .replace(/^-|-$/g, '')
  const { busy, run, error, clearError } = useOperation()
  const handleError =
    !first && slug && !handlePattern.test(slug)
      ? 'Use lowercase letters, numbers and single hyphens between words.'
      : undefined
  useSettingsDraft(!first && !!(name.trim() || slug))
  return (
    <PanelForm
      className={
        first ? undefined : 'sm:grid sm:grid-cols-[minmax(0,1fr)_15rem] sm:items-center sm:gap-x-10'
      }
      onSubmit={(event) => {
        event.preventDefault()
        if (!name.trim() || !slug) return
        void run(async () => {
          const result = await authClient.organization.create({ name: name.trim(), slug })
          if (result.error) {
            if (result.error.code === 'ORGANIZATION_ALREADY_EXISTS')
              throw new Error('That handle is taken. Try another one.')
            throw new Error(result.error.message || 'Couldn’t create the organization. Try again.')
          }
          await navigate({ to: '/', replace: true, ignoreBlocker: true })
        })
      }}
    >
      {!first && <OrganizationPreview name={name} slug={slug} />}
      <div className={first ? 'contents' : 'flex min-w-0 flex-col gap-5'}>
        {!first && (
          <p className="text-sm leading-relaxed text-muted">
            Your new organization starts with just you as the owner. You can invite teammates and
            create boards next.
          </p>
        )}
        <OrganizationFields
          name={name}
          slug={slug}
          disabled={busy}
          onName={(value) => {
            setName(value)
            clearError()
          }}
          onSlug={(value) => {
            setHandle(value)
            clearError()
          }}
          handleError={handleError}
        />
        {error}
        <div className={first ? 'contents' : 'flex flex-wrap items-center gap-x-5 gap-y-2 pt-1'}>
          <Button
            type="submit"
            disabled={busy || !name.trim() || !slug || !!handleError}
            className={
              first
                ? 'min-h-10 rounded-xl text-sm'
                : 'group min-h-10 rounded-full px-4 shadow-float'
            }
          >
            {busy ? 'Creating…' : 'Create organization'}{' '}
            <ArrowRight className="motion-safe:transition-transform motion-safe:group-hover:translate-x-0.5" />
          </Button>
          {first ? (
            <Button
              variant="text"
              disabled={busy}
              onClick={() =>
                void run(async () => {
                  const result = await authClient.signOut()
                  if (result.error) throw new Error('Couldn’t sign out. Try again.')
                  window.location.assign('/login')
                })
              }
            >
              Sign out
            </Button>
          ) : (
            <Link
              to="/settings/organizations"
              className="rounded-lg py-2 text-[13px] font-medium text-muted hover:text-ink hover:underline hover:underline-offset-4"
            >
              Cancel
            </Link>
          )}
        </div>
      </div>
    </PanelForm>
  )
}
