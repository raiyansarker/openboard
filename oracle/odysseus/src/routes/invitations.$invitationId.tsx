import { createFileRoute, Link } from '@tanstack/react-router'
import { useEffect, useState } from 'react'
import { authClient } from '../client/auth-client'
import { AccountPage } from '../components/account-page'
import { useOperation } from '../components/primitives'
import { Button } from '../components/ui'

export const Route = createFileRoute('/invitations/$invitationId')({
  headers: () => ({
    'Cache-Control': 'private, no-store',
    'Referrer-Policy': 'no-referrer',
    'X-Robots-Tag': 'noindex, nofollow',
  }),
  head: () => ({
    meta: [
      { title: 'Organization invitation · Open Board' },
      { name: 'robots', content: 'noindex, nofollow' },
      { name: 'referrer', content: 'no-referrer' },
    ],
  }),
  component: InvitationPage,
})

function InvitationPage() {
  const { invitationId } = Route.useParams()
  return <Invitation key={invitationId} id={invitationId} />
}
function Invitation({ id }: { id: string }) {
  const { data } = authClient.useSession()
  const [invite, setInvite] = useState<{
    organizationName: string
    role: string | null
    inviterEmail: string
  }>()
  const [problem, setProblem] = useState('')
  const [attempt, setAttempt] = useState(0)
  const { run, busy, error } = useOperation()
  useEffect(() => {
    let active = true
    if (attempt) setProblem('')
    authClient.organization
      .getInvitation({ query: { id } })
      .then((result) => {
        if (!active) return
        if (result.error) {
          if (result.error.status >= 500) throw result.error
          setProblem(
            result.error.status === 403
              ? 'Use the verified email address on the invitation.'
              : 'This invitation has expired or is no longer available.',
          )
        } else if (result.data.role !== 'member' && result.data.role !== 'admin') {
          setProblem('Ask an owner or admin for a new member or admin invitation.')
        } else setInvite(result.data)
      })
      .catch(() => {
        if (active)
          setProblem('Couldn’t load your invitation. Check your connection and try again.')
      })
    return () => {
      active = false
    }
  }, [id, attempt])
  const respond = (accept: boolean) =>
    void run(async () => {
      const input = { invitationId: id }
      const result = accept
        ? await authClient.organization.acceptInvitation(input)
        : await authClient.organization.rejectInvitation(input)
      if (result.error)
        throw new Error(result.error.message || 'Couldn’t respond to this invitation.')
      window.location.replace('/')
    })
  return (
    <AccountPage
      title="Organization invitation"
      subtitle={data ? `Signed in as ${data.user.email}` : 'Review your invitation'}
    >
      {invite ? (
        <div className="space-y-5">
          <p className="wrap-anywhere text-center text-base">
            <strong>{invite.inviterEmail}</strong> invited you to join{' '}
            <strong>{invite.organizationName}</strong> as{' '}
            {invite.role === 'admin' ? 'an admin' : 'a member'}.
          </p>
          <div className="flex gap-3">
            <Button variant="secondary" disabled={busy} onClick={() => respond(false)}>
              Decline
            </Button>
            <Button disabled={busy} className="h-11 flex-1" onClick={() => respond(true)}>
              Accept invitation
            </Button>
          </div>
        </div>
      ) : problem ? (
        <div className="space-y-3 text-center">
          <p role="alert" className="text-danger">
            {problem}
          </p>
          <Button variant="secondary" onClick={() => setAttempt((n) => n + 1)}>
            Try again
          </Button>
        </div>
      ) : (
        <p role="status">Loading invitation…</p>
      )}
      {error}
      <div className="mt-6 flex justify-center gap-5 text-[13px] font-medium text-muted">
        <Link to="/" className="hover:underline">
          Back
        </Link>
        <Button
          variant="text"
          disabled={busy}
          onClick={() =>
            void run(async () => {
              const result = await authClient.signOut()
              if (result.error) throw new Error('Couldn’t sign out. Try again.')
              window.location.assign(`/login?invite=${encodeURIComponent(id)}`)
            })
          }
        >
          Switch account
        </Button>
      </div>
    </AccountPage>
  )
}
