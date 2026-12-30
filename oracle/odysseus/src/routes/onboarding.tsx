import { createFileRoute } from '@tanstack/react-router'
import { AccountPage } from '../components/account-page'
import { CreateOrganizationForm } from '../components/create-organization'
import { InvitationInbox } from '../components/invitations'

export const Route = createFileRoute('/onboarding')({
  head: () => ({ meta: [{ title: 'Get started · OpenBoard' }] }),
  component: () => (
    <AccountPage
      title="Welcome to OpenBoard"
      subtitle="Open a shared board, join a team or create your own organization."
    >
      <InvitationInbox />
      <h2 className="mb-4 text-lg font-semibold tracking-tight">Create an organization</h2>
      <CreateOrganizationForm first />
    </AccountPage>
  ),
})
