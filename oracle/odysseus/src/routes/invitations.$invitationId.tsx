import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { createFileRoute, Link, useNavigate } from '@tanstack/react-router'
import { useAccount } from '../account'
import { api, ApiError, organizationsQuery } from '../api'
import { inboxQuery } from '../invitations'

export const Route = createFileRoute('/invitations/$invitationId')({
  head: () => ({
    meta: [
      { title: 'Organization invitation · OpenBoard' },
      { name: 'robots', content: 'noindex,nofollow' },
    ],
  }),
  component: InvitationPage,
})

function InvitationPage() {
  const { invitationId } = Route.useParams()
  const user = useAccount()
  const cache = useQueryClient()
  const navigate = useNavigate()
  const pending = useQuery(inboxQuery)
  const offer = pending.data?.find((item) => item.id === invitationId.toLowerCase())
  const respond = useMutation({
    mutationFn: async (decision: 'accept' | 'decline') => {
      if (!offer) throw new Error('This invitation is unavailable.')
      await api('invitations/' + offer.id + '/' + decision, {})
    },
    onSuccess: async () => {
      await Promise.all([
        cache.invalidateQueries({ queryKey: organizationsQuery.queryKey }),
        cache.invalidateQueries({ queryKey: ['boards'] }),
      ])
      await navigate({ to: '/', replace: true })
      await cache.invalidateQueries({ queryKey: inboxQuery.queryKey })
    },
  })
  const unavailable = !offer || (respond.error instanceof ApiError && respond.error.status === 404)
  return (
    <main className="invite-review">
      <Link to="/">All boards</Link>
      {pending.isPending ? (
        <p role="status">Looking for this invitation…</p>
      ) : pending.error ? (
        <p role="alert">
          Couldn’t load invitations. <button onClick={() => pending.refetch()}>Retry</button>
        </p>
      ) : unavailable ? (
        <>
          <h1>Invitation unavailable</h1>
          <p>
            This invitation may have expired or been withdrawn. You’re signed in as{' '}
            <b>{user.email}</b>. If you received it at another address, sign out and try that
            account.
          </p>
        </>
      ) : (
        <>
          <h1>Join {offer.organizationName}?</h1>
          <p>
            <b>{offer.inviterName}</b> invited <b>{user.email}</b> to join as{' '}
            {offer.role === 'admin' ? 'an admin' : 'a member'}.
          </p>
          <p>
            You'll be able to edit every board in this organization.
            {offer.role === 'admin' && ' You can also invite people and manage members.'}
          </p>
          <p className="subtle">
            Expires{' '}
            <time dateTime={offer.expiresAt}>{new Date(offer.expiresAt).toLocaleString()}</time>
          </p>
          <div className="toolbar">
            <button
              className="primary"
              disabled={respond.isPending}
              onClick={() => respond.mutate('accept')}
            >
              Join organization
            </button>
            <button disabled={respond.isPending} onClick={() => respond.mutate('decline')}>
              Decline
            </button>
          </div>
          {respond.error && <p role="alert">{respond.error.message}</p>}
        </>
      )}
    </main>
  )
}
