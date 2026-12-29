import { createFileRoute, Link } from '@tanstack/react-router'
import { authClient } from '../client/auth-client'
import { Edit, Plus } from '../components/icons'
import { OrganizationEntry } from '../components/organization-entry'
import { SettingsPage } from '../components/settings-page'
import { buttonStyle } from '../components/ui'
import { Avatar } from '../components/workspace-menus'
import { organizationDirectory } from '../server/queries'

export const Route = createFileRoute('/settings')({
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
    <SettingsPage title="Settings">
      {data && (
        <div className="flex flex-wrap items-center gap-3 rounded-2xl bg-linear-to-br from-violet-100/80 to-soft p-4">
          <Avatar
            name={data.user.name}
            image={data.user.image}
            className="size-14 ring-3 ring-white shadow-card"
          />
          <div className="min-w-0 flex-1">
            <p className="truncate text-lg font-semibold tracking-tight">{data.user.name}</p>
            <p className="truncate text-[13px] text-muted">{data.user.email}</p>
          </div>
          <Link
            className={buttonStyle('secondary', 'rounded-full bg-white max-sm:w-full')}
            to="/profile"
          >
            <Edit size={14} />
            Edit profile
          </Link>
        </div>
      )}
      <h2 className="mt-6 mb-3 font-semibold">Current organization</h2>
      {active ? (
        <OrganizationEntry org={active} active />
      ) : (
        <Link to="/organizations" className={buttonStyle('secondary')}>
          Choose organization
        </Link>
      )}
      <Link to="/organizations/new" className={buttonStyle('text', 'mt-5')}>
        <Plus /> Create organization
      </Link>
    </SettingsPage>
  )
}
