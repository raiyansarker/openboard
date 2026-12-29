import { createFileRoute, Link } from '@tanstack/react-router'
import { useState } from 'react'
import { Plus, Search } from '../components/icons'
import { OrganizationEntry } from '../components/organization-entry'
import { SettingsPage } from '../components/settings-page'
import { Button, buttonStyle } from '../components/ui'
import { can } from '../domain/permissions'
import { organizationDirectory } from '../server/queries'

export const Route = createFileRoute('/settings/organizations/')({
  head: () => ({ meta: [{ title: 'Organizations · OpenBoard' }] }),
  loader: () => organizationDirectory(),
  component: Organizations,
})

function Organizations() {
  const { organizationId } = Route.useRouteContext()
  const organizations = Route.useLoaderData()
  const [search, setSearch] = useState('')
  const query = search.trim().toLowerCase()
  const matches = organizations.filter((org) =>
    [org.name, `@${org.slug}`].some((value) => value.toLowerCase().includes(query)),
  )
  return (
    <SettingsPage
      title="Organizations"
      canInvite={can(
        organizations.find((org) => org.id === organizationId)?.role,
        'invitation.create',
      )}
      action={
        <Link to="/settings/organizations/new" className={buttonStyle('primary', 'rounded-full')}>
          <Plus />
          Create organization
        </Link>
      }
    >
      <p className="-mt-3 mb-5 text-sm leading-relaxed text-muted">
        {organizations.length > 1 ? (
          <>
            Open <strong className="font-medium text-ink">Settings</strong> to manage an
            organization while staying in your current workspace. Choose{' '}
            <strong className="font-medium text-ink">Switch</strong> to open its boards.
          </>
        ) : (
          'Each organization has its own boards, members and settings.'
        )}
      </p>
      {organizations.length > 1 && (
        <label className="relative mb-3">
          <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 text-muted" />
          <input
            type="search"
            className="rounded-full pl-10"
            placeholder="Find by name or handle"
            aria-label="Find an organization"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </label>
      )}
      <ul className="divide-y divide-line">
        {matches.map((org) => (
          <li key={org.id} className="py-1.5">
            <OrganizationEntry org={org} active={org.id === organizationId} />
          </li>
        ))}
      </ul>
      {!matches.length && (
        <div className="py-6 text-center">
          <p role="status" className="text-muted">
            No organizations match your search.
          </p>
          <Button variant="text" className="mt-2" onClick={() => setSearch('')}>
            Clear search
          </Button>
        </div>
      )}
    </SettingsPage>
  )
}
