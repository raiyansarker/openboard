import { createFileRoute, Link } from '@tanstack/react-router'
import { useState } from 'react'
import { Plus, Search } from '../components/icons'
import { OrganizationEntry } from '../components/organization-entry'
import { SettingsPage } from '../components/settings-page'
import { Button, buttonStyle } from '../components/ui'
import { organizationDirectory } from '../server/queries'

export const Route = createFileRoute('/organizations/')({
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
      wide
      action={
        <Link to="/organizations/new" className={buttonStyle('primary', 'rounded-full')}>
          <Plus />
          Create organization
        </Link>
      }
    >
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
          <li key={org.id} className="py-4 last:pb-0">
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
