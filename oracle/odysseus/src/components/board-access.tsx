import { Link } from '@tanstack/react-router'
import { authClient } from '../client/auth-client'
import type { BoardEnd } from '../client/use-board'
import { ArrowRight, Users } from './icons'
import { useOperation } from './primitives'
import { Button, buttonStyle, CenterPage } from './ui'

export function BoardSwitch({ organization }: { organization: { id: string; name: string } }) {
  const { busy, run, error } = useOperation()
  return (
    <CenterPage>
      <div className="w-full max-w-sm space-y-4 rounded-[24px] bg-white p-6 font-account shadow-float">
        <Users className="mx-auto text-accent" size={28} />
        <h1 className="text-xl font-semibold tracking-tight">Switch organizations?</h1>
        <p className="wrap-anywhere leading-relaxed text-muted">
          This board belongs to <strong className="text-ink">{organization.name}</strong>. Switching
          changes the active organization in your other tabs too.
        </p>
        {error}
        <Button
          className="w-full rounded-full"
          disabled={busy}
          onClick={() =>
            void run(async () => {
              const result = await authClient.organization.setActive({
                organizationId: organization.id,
              })
              if (result.error)
                throw new Error(
                  'Couldn’t switch organizations. Check your membership and try again.',
                )
              window.location.reload()
            })
          }
        >
          {busy ? 'Switching…' : 'Switch and open board'} <ArrowRight />
        </Button>
        <Link to="/" className={buttonStyle('text')}>
          Back to my boards
        </Link>
      </div>
    </CenterPage>
  )
}

export function BoardUnavailable({ reason }: { reason: BoardEnd }) {
  const signedOut = reason === 'signed-out'
  return (
    <CenterPage>
      <h1>
        {reason === 'deleted'
          ? 'This board was deleted'
          : signedOut
            ? 'Your session ended'
            : 'Board unavailable'}
      </h1>
      {reason === 'unavailable' && (
        <p className="max-w-sm text-muted">
          Your active organization or access may have changed, or someone may have deleted this
          board.
        </p>
      )}
      {reason !== 'deleted' && (
        <Button onClick={() => window.location.reload()}>
          {signedOut ? 'Sign in again' : 'Check access'}
        </Button>
      )}
      <Link
        to="/"
        className={buttonStyle(reason === 'deleted' ? 'primary' : 'text')}
        reloadDocument
      >
        Go to Open Board
      </Link>
    </CenterPage>
  )
}
