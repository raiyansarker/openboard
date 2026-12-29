import { createFileRoute, Link } from '@tanstack/react-router'
import { useState } from 'react'
import { authClient } from '../client/auth-client'
import { OpenOrganization, useOrganizationRole } from '../components/organization-entry'
import { OrganizationFields } from '../components/organization-fields'
import { Invitations, People } from '../components/organization-people'
import { useOperation } from '../components/primitives'
import { useSettingsDraft } from '../components/settings-draft'
import { PhotoField, SettingsPage } from '../components/settings-page'
import { Button, buttonStyle, PanelForm } from '../components/ui'
import { Avatar } from '../components/workspace-menus'

export const Route = createFileRoute('/organizations/$organizationId/settings')({
  validateSearch: (search: Record<string, unknown>): { section?: 'Members' | 'Invitations' } =>
    search.section === 'Members' || search.section === 'Invitations'
      ? { section: search.section }
      : {},
  head: () => ({ meta: [{ title: 'Organization settings · OpenBoard' }] }),
  component: OrganizationSettings,
})

function OrganizationSettings() {
  const { organizationId } = Route.useParams()
  return (
    <SettingsPage wide title="Organization settings">
      <OrganizationDetails key={organizationId} id={organizationId} />
    </SettingsPage>
  )
}

function OrganizationDetails({ id }: { id: string }) {
  const { organizationId } = Route.useRouteContext()
  const { data, isPending, error, refetch } = authClient.useListOrganizations()
  const org = data?.find((item) => item.id === id)
  const { section: requested } = Route.useSearch()
  const navigate = Route.useNavigate()
  const { role, manage, retry } = useOrganizationRole(id)
  if (isPending || role === undefined) return <p role="status">Loading settings…</p>
  if (error || !org || !role)
    return (
      <div className="space-y-3">
        <p role="alert">Couldn’t load this organization. Check your access and try again.</p>
        <Button
          variant="secondary"
          onClick={() => {
            retry()
            void refetch()
          }}
        >
          Try again
        </Button>
      </div>
    )
  const section = requested === 'Invitations' && !manage ? 'General' : (requested ?? 'General')
  const tabs = ['General', 'Members', 'Invitations'] as const
  return (
    <>
      <div className="mb-3 flex flex-wrap items-center gap-3">
        {(!manage || section !== 'General') && (
          <Avatar square name={org.name} image={org.logo} className="size-11 rounded-xl text-lg" />
        )}
        <div className="min-w-0 flex-1">
          <h2 className="truncate text-base font-semibold" title={org.name}>
            {org.name}
          </h2>
          <div className="flex flex-wrap items-center gap-x-2 text-[13px] text-muted">
            <span className="truncate">@{org.slug}</span>
            <span className="shrink-0 font-medium capitalize">{role}</span>
          </div>
        </div>
        {id !== organizationId && <OpenOrganization id={id} name={org.name} />}
      </div>
      <div className="mb-5 flex gap-4 border-b border-line sm:gap-6">
        {tabs.map(
          (tab) =>
            (tab !== 'Invitations' || manage) && (
              <button
                key={tab}
                type="button"
                className="-mb-px min-h-10 border-b-2 border-transparent px-0.5 text-[13px] font-semibold text-muted hover:text-ink aria-pressed:border-accent aria-pressed:text-accent"
                aria-pressed={section === tab}
                onClick={() =>
                  void navigate({
                    search: tab === 'General' ? {} : { section: tab },
                    replace: true,
                  })
                }
              >
                {tab}
              </button>
            ),
        )}
      </div>
      {section === 'Members' ? (
        <People id={id} role={role} />
      ) : section === 'Invitations' && manage ? (
        <Invitations id={id} name={org.name} />
      ) : manage ? (
        <OrganizationForm organization={org} />
      ) : (
        <div className="space-y-4">
          <p className="leading-relaxed text-muted">
            You can view and edit every board in this organization. Only owners and admins can
            change organization settings.
          </p>
          <div className="flex flex-wrap gap-2">
            <Button
              variant="secondary"
              className="rounded-full"
              onClick={() => void navigate({ search: { section: 'Members' }, replace: true })}
            >
              View members
            </Button>
            {organizationId === id && (
              <Link to="/" className={buttonStyle('primary', 'rounded-full')}>
                Open boards
              </Link>
            )}
          </div>
        </div>
      )}
    </>
  )
}

function OrganizationForm({
  organization,
}: {
  organization: { id: string; name: string; slug: string; logo?: string | null }
}) {
  const [name, setName] = useState(organization.name)
  const [slug, setSlug] = useState(organization.slug)
  const [logo, setLogo] = useState(organization.logo ?? null)
  const [preparing, setPreparing] = useState(false)
  const [saved, setSaved] = useState(false)
  const { busy, error, run } = useOperation()
  const changed =
    name.trim() !== organization.name ||
    slug !== organization.slug ||
    logo !== (organization.logo ?? null)
  useSettingsDraft((changed && !saved) || preparing)
  return (
    <PanelForm
      onSubmit={(e) => {
        e.preventDefault()
        if (preparing || !name.trim() || !slug || !changed) return
        void run(async () => {
          const result = await authClient.organization.update({
            organizationId: organization.id,
            data: { name: name.trim(), slug, logo },
          })
          if (result.error) {
            if (result.error.code === 'ORGANIZATION_SLUG_ALREADY_TAKEN')
              throw new Error('That handle is taken. Try another one.')
            throw new Error(result.error.message || 'Couldn’t save organization settings.')
          }
          setName(name.trim())
          setSaved(true)
        })
      }}
    >
      <PhotoField
        onPreparing={setPreparing}
        name={name}
        value={logo}
        square
        disabled={busy}
        onChange={(value) => {
          setLogo(value)
          setSaved(false)
        }}
      />
      <OrganizationFields
        name={name}
        slug={slug}
        disabled={busy}
        onName={(value) => {
          setName(value)
          setSaved(false)
        }}
        onSlug={(value) => {
          setSlug(value)
          setSaved(false)
        }}
      />
      {error}
      <div className="flex flex-wrap items-center justify-end gap-4 border-t border-line pt-4">
        {changed && (
          <Button
            variant="text"
            disabled={busy || preparing}
            onClick={() => {
              setName(organization.name)
              setSlug(organization.slug)
              setLogo(organization.logo ?? null)
              setSaved(false)
            }}
          >
            Discard changes
          </Button>
        )}
        {saved && (
          <span role="status" className="text-success">
            Settings saved
          </span>
        )}
        <Button type="submit" disabled={busy || preparing || !changed || !name.trim() || !slug}>
          {busy ? 'Saving…' : 'Save changes'}
        </Button>
      </div>
    </PanelForm>
  )
}
