import { createFileRoute } from '@tanstack/react-router'
import { CreateOrganizationForm } from '../components/create-organization'
import { SettingsPage } from '../components/settings-page'

export const Route = createFileRoute('/settings/organizations/new')({
  head: () => ({ meta: [{ title: 'New organization · Open Board' }] }),
  component: () => (
    <SettingsPage title="Create organization">
      <CreateOrganizationForm />
    </SettingsPage>
  ),
})
