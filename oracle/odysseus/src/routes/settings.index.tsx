import { createFileRoute, Link } from '@tanstack/react-router'
import { authClient } from '../client/auth-client'
import { DensityPreference } from '../components/display-density'
import { ArrowRight, Edit, Plus } from '../components/icons'
import { OrganizationEntry } from '../components/organization-entry'
import { ProfileCover, SettingsPage } from '../components/settings-page'
import { buttonStyle } from '../components/ui'
import { Avatar } from '../components/workspace-menus'
import { can } from '../domain/permissions'
import { organizationDirectory } from '../server/queries'

export const Route = createFileRoute('/settings/')({
  head: () => ({ meta: [{ title: 'Settings · Open Board' }] }),
  loader: () => organizationDirectory(),
  component: Settings,
})

function Settings() {
  const { organizationId } = Route.useRouteContext()
  const { data } = authClient.useSession()
  const organizations = Route.useLoaderData()
  const active = organizations.find((org) => org.id === organizationId)
  return (
    <SettingsPage title="Settings" canInvite={can(active?.role, 'invitation.create')}>
      {data && (
        <div className="border-b border-line pb-6">
          <ProfileCover />
          <div className="relative -mt-9 flex items-end justify-between gap-3 px-3 sm:-mt-10 sm:px-5">
            <Avatar
              name={data.user.name}
              image={data.user.image}
              className="size-[72px] text-2xl shadow-card ring-4 ring-white sm:size-20"
            />
            <Link
              className={buttonStyle('secondary', 'relative top-2 rounded-full', 'sm')}
              to="/settings/profile"
            >
              <Edit size={15} /> Edit profile
            </Link>
          </div>
          <div className="mt-3 px-1 sm:px-4">
            <p className="truncate text-[21px] font-[650] tracking-tight">{data.user.name}</p>
            <p className="truncate text-sm text-muted">{data.user.email}</p>
          </div>
        </div>
      )}
      <div className="border-b border-line py-5">
        <DensityPreference />
      </div>
      <div className="mt-6 mb-2 flex flex-wrap items-center justify-between gap-2">
        <h2 className="section-title">Current organization</h2>
        {organizations.length > 1 && (
          <Link
            to="/settings/organizations"
            className="inline-flex items-center gap-1 text-[13px] font-semibold text-accent"
          >
            View all ({organizations.length}) <ArrowRight size={14} />
          </Link>
        )}
      </div>
      {active ? (
        <OrganizationEntry org={active} active />
      ) : (
        <Link to="/settings/organizations" className={buttonStyle('secondary')}>
          Choose organization
        </Link>
      )}
      <Link
        to="/settings/organizations/new"
        className={buttonStyle('text', 'mt-3 min-h-9 gap-1.5')}
      >
        <Plus /> Create organization
      </Link>
    </SettingsPage>
  )
}
