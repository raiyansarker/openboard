import { createFileRoute, Link } from '@tanstack/react-router'
import { authClient } from '../client/auth-client'
import { Edit, Plus } from '../components/icons'
import { OrganizationEntry } from '../components/organization-entry'
import { SettingsPage } from '../components/settings-page'
import { buttonStyle } from '../components/ui'
import { Avatar } from '../components/workspace-menus'
import { can } from '../domain/permissions'
import { organizationDirectory } from '../client/queries'

export const Route = createFileRoute('/settings/')({
  head: () => ({ meta: [{ title: 'Settings · OpenBoard' }] }),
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
        <div className="flex flex-wrap items-center gap-4 border-b border-line pb-7">
          <Avatar name={data.user.name} image={data.user.image} className="size-14" />
          <div className="min-w-0 flex-1">
            <p className="truncate text-lg font-semibold tracking-tight">{data.user.name}</p>
            <p className="truncate text-[13px] text-muted">{data.user.email}</p>
          </div>
          <Link className={buttonStyle('text', 'text-accent')} to="/settings/profile">
            <Edit size={14} />
            Edit profile
          </Link>
        </div>
      )}
      <h2 className="mt-7 mb-5 text-sm font-semibold text-muted">Current organization</h2>
      {active ? (
        <OrganizationEntry org={active} active />
      ) : (
        <Link to="/settings/organizations" className={buttonStyle('secondary')}>
          Choose organization
        </Link>
      )}
      <Link to="/settings/organizations/new" className={buttonStyle('text', 'mt-5')}>
        <Plus /> Create organization
      </Link>
    </SettingsPage>
  )
}
