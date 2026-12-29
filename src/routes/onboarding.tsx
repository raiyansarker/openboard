import { createFileRoute } from '@tanstack/react-router'
import { AccountPage } from '../components/account-page'
import { CreateOrganizationForm } from '../components/create-organization'
import { InvitationInbox } from '../components/invitations'

export const Route = createFileRoute('/onboarding')({
  head: () => ({ meta: [{ title: 'Create your organization · OpenBoard' }] }),
  component: () => (
    <AccountPage
      title="Create your organization"
      subtitle="Choose a name your team will recognize."
    >
      <InvitationInbox />
      <CreateOrganizationForm first />
    </AccountPage>
  ),
})
