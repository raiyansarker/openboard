import { queryOptions, useQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { api } from './api'

export type Invitation = {
  id: string
  email: string
  role: 'member' | 'admin'
  inviterName: string
  organizationName: string
  expiresAt: string
}

export const inboxQuery = queryOptions({
  queryKey: ['invitations'],
  queryFn: () => api<Invitation[]>('invitations'),
  refetchOnWindowFocus: 'always',
  staleTime: 0,
})

export function InvitationInbox() {
  const inbox = useQuery(inboxQuery)
  if (inbox.error)
    return (
      <p role="alert">
        Couldn’t load invitations. <button onClick={() => inbox.refetch()}>Retry</button>
      </p>
    )
  if (!inbox.data?.length) return null
  return (
    <section className="inbox" aria-label="Your invitations">
      <h2>Your invitations</h2>
      {inbox.data.map((offer) => (
        <div className="invitation" key={offer.id}>
          <span>
            <b>{offer.inviterName}</b> invited you to <b>{offer.organizationName}</b> as{' '}
            {offer.role === 'admin' ? 'an admin' : 'a member'}.
          </span>
          <Link to="/invitations/$invitationId" params={{ invitationId: offer.id }}>
            Review invitation
          </Link>
        </div>
      ))}
    </section>
  )
}
