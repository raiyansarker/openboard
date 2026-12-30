import { createFileRoute, Link, notFound, useRouter } from '@tanstack/react-router'
import { api } from '../client/api'
import { authClient } from '../client/auth-client'
import { AccountPage } from '../components/account-page'
import { useOperation } from '../components/primitives'
import { SharedBoard } from '../components/shared-board'
import { Button, buttonStyle, CenterPage } from '../components/ui'
import { id } from '../domain/commands'
import { respondToBoard } from '../server/board-guests'
import { guestBoard } from '../server/public-board'

export const Route = createFileRoute('/shared/$key')({
  server: { handlers: { POST: ({ request, params }) => respondToBoard(request, params.key) } },
  loader: async ({ params }) => {
    if (!id.safeParse(params.key).success) throw notFound()
    const grant = await guestBoard({ data: params.key })
    if (!grant) throw notFound()
    return grant
  },
  headers: () => ({
    'Cache-Control': 'private, no-store',
    'Referrer-Policy': 'no-referrer',
    'X-Robots-Tag': 'noindex, nofollow',
  }),
  head: () => ({
    meta: [
      { title: 'Shared board · OpenBoard' },
      { name: 'robots', content: 'noindex, nofollow' },
      { name: 'referrer', content: 'no-referrer' },
    ],
  }),
  notFoundComponent: Unavailable,
  component: GuestPage,
})

function SwitchAccount() {
  const { busy, run, error } = useOperation()
  return (
    <>
      <Button
        variant="text"
        disabled={busy}
        onClick={() =>
          void run(async () => {
            const result = await authClient.signOut()
            if (result.error) throw new Error('Couldn’t sign out. Try again.')
            window.location.reload()
          })
        }
      >
        Switch account
      </Button>
      {error}
    </>
  )
}

function Unavailable() {
  return (
    <CenterPage>
      <h1>Board unavailable</h1>
      <p className="max-w-sm">
        Sign in with the verified address on the invitation. The link may also have expired or been
        revoked.
      </p>
      <Link to="/" className={buttonStyle()}>
        OpenBoard home
      </Link>
      <SwitchAccount />
    </CenterPage>
  )
}

function GuestPage() {
  const { key } = Route.useParams()
  const grant = Route.useLoaderData()
  const router = useRouter()
  const { busy, run, error } = useOperation()
  if (grant.kind === 'accepted')
    return <SharedBoard key={key} snapshot={grant.snapshot} role={grant.role} link={key} />
  function respond(accept: boolean) {
    void run(async () => {
      await api.respondToBoard(
        key,
        accept ? { type: 'accept', role: grant.role } : { type: 'decline' },
      )
      if (accept) await router.invalidate()
      else window.location.replace('/')
    })
  }
  return (
    <AccountPage
      title="Board invitation"
      subtitle={`${grant.invitedBy} invited you to a board in ${grant.organization}.`}
    >
      <div className="space-y-5 text-center wrap-anywhere">
        <section className="rounded-2xl bg-violet-50 p-5">
          <p className="text-xs font-semibold text-accent">
            {grant.role === 'editor' ? 'Guest editor' : 'Guest viewer'}
          </p>
          <h2 className="my-2 text-xl font-semibold">{grant.title}</h2>
          <p className="text-sm leading-relaxed">
            You can{' '}
            {grant.role === 'editor' ? 'edit cards and lists' : 'view cards, photos and comments'}{' '}
            on this board only.
          </p>
          <p className="mt-3 text-xs text-muted">
            Expires{' '}
            {new Date(grant.expiresAt).toLocaleDateString('en-US', {
              dateStyle: 'medium',
              timeZone: 'UTC',
            })}{' '}
            (UTC)
          </p>
        </section>
        <div className="flex items-center gap-3">
          <Button variant="secondary" disabled={busy} onClick={() => respond(false)}>
            Decline
          </Button>
          <Button className="h-11 flex-1" disabled={busy} onClick={() => respond(true)}>
            Accept invitation
          </Button>
        </div>
        {error}
        <SwitchAccount />
      </div>
    </AccountPage>
  )
}
