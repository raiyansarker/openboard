import { createFileRoute, Link } from '@tanstack/react-router'
import { authClient } from '../client/auth-client'
import { OpenOrganization, useOrganizationRole } from '../components/organization-entry'
import { handlePattern, OrganizationFields } from '../components/organization-fields'
import { Invitations, People } from '../components/organization-people'
import { useSettingsForm } from '../components/settings-form'
import { organizationSection, PhotoField, SettingsPage } from '../components/settings-page'
import { Button, buttonStyle, PanelForm } from '../components/ui'
import { Avatar } from '../components/workspace-menus'

export const Route = createFileRoute('/settings/organization')({
  validateSearch: (search: Record<string, unknown>) => ({
    ...(typeof search.org === 'string' && search.org ? { org: search.org } : {}),
    ...(search.section === 'Members' || search.section === 'Invitations'
      ? { section: search.section }
      : {}),
  }),
  head: () => ({ meta: [{ title: 'Organization settings · Open Board' }] }),
  component: OrganizationSettings,
})

function OrganizationSettings() {
  const { organizationId: active } = Route.useRouteContext()
  const { org } = Route.useSearch()
  const organizationId = org ?? active
  if (!organizationId)
    return (
      <SettingsPage title="Organization settings">
        <Link to="/settings/organizations">Choose organization</Link>
      </SettingsPage>
    )
  return <OrganizationPage key={organizationId} id={organizationId} />
}

function OrganizationPage({ id }: { id: string }) {
  const access = useOrganizationRole(id)
  const { section: requested } = Route.useSearch()
  const section = organizationSection(requested, access.canInvite)
  return (
    <SettingsPage
      title={section === 'General' ? 'Organization settings' : section}
      canInvite={access.canInvite}
    >
      <OrganizationDetails id={id} section={section} {...access} />
    </SettingsPage>
  )
}

function OrganizationDetails({
  id,
  role,
  manage,
  canInvite,
  retry,
  section,
}: { id: string; section: 'General' | 'Members' | 'Invitations' } & ReturnType<
  typeof useOrganizationRole
>) {
  const { organizationId } = Route.useRouteContext()
  const { data, isPending, error, refetch } = authClient.useListOrganizations()
  const org = data?.find((item) => item.id === id)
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
  return (
    <>
      <div className="mb-5 flex flex-wrap items-center gap-3 border-b border-line pb-5">
        {(!manage || section !== 'General') && (
          <Avatar square name={org.name} image={org.logo} className="size-11 text-lg" />
        )}
        <div className="min-w-0 flex-1">
          <h2 className="truncate text-base font-semibold" title={org.name}>
            {org.name}
          </h2>
          <div className="flex flex-wrap items-center gap-x-2 text-[13px] text-muted">
            <span className="truncate">@{org.slug}</span>
            <span className="shrink-0 rounded-full bg-violet-50 px-2 py-0.5 text-xs font-medium text-accent capitalize">
              {role}
            </span>
          </div>
        </div>
        {id !== organizationId && <OpenOrganization id={id} name={org.name} />}
      </div>
      {section === 'Members' ? (
        <People id={id} role={role} />
      ) : section === 'Invitations' && canInvite ? (
        <Invitations role={role} id={id} name={org.name} />
      ) : manage ? (
        <OrganizationForm organization={org} />
      ) : (
        <div className="space-y-4">
          <p className="leading-relaxed text-muted">
            You can view and edit every board in this organization. Only owners and admins can
            change organization settings.
          </p>
          <div className="flex flex-wrap gap-2">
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
  const {
    values: { name, slug, logo },
    update,
    busy,
    submit,
    setPreparing,
    actions,
  } = useSettingsForm({
    name: organization.name,
    slug: organization.slug,
    logo: organization.logo ?? null,
  })
  const handleError = !slug
    ? 'Enter an organization handle.'
    : !handlePattern.test(slug)
      ? 'Use lowercase letters, numbers and single hyphens between words.'
      : undefined
  return (
    <PanelForm
      onSubmit={submit(async (data) => {
        const result = await authClient.organization.update({
          organizationId: organization.id,
          data,
        })
        if (result.error) {
          if (result.error.code === 'ORGANIZATION_SLUG_ALREADY_TAKEN')
            throw new Error('That handle is taken. Try another one.')
          throw new Error(result.error.message || 'Couldn’t save organization settings.')
        }
      })}
    >
      <PhotoField
        onPreparing={setPreparing}
        name={name}
        value={logo}
        square
        disabled={busy}
        onChange={(logo) => update({ logo })}
      />
      <OrganizationFields
        name={name}
        slug={slug}
        disabled={busy}
        handleError={handleError}
        onName={(name) => update({ name })}
        onSlug={(slug) => update({ slug })}
      />
      {actions('Settings saved', !!handleError)}
    </PanelForm>
  )
}
