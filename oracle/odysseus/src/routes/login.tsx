import { createFileRoute } from '@tanstack/react-router'
import { useState } from 'react'
import { authClient } from '../client/auth-client'
import { AccountPage } from '../components/account-page'
import { Button } from '../components/ui'
import { boardPath } from '../domain/board-path'
import { loginOptions } from '../server/queries'

export const Route = createFileRoute('/login')({
  head: () => ({ meta: [{ title: 'Sign in · Open Board' }] }),
  loader: () => loginOptions(),
  validateSearch: (search): { error?: string; invite?: string; next?: string } => ({
    next: search.next === '/agents/authorize' ? search.next : boardPath(search.next),
    invite:
      typeof search.invite === 'string' && /^[a-zA-Z0-9_-]{1,128}$/.test(search.invite)
        ? search.invite
        : undefined,
    error: typeof search.error === 'string' ? search.error : undefined,
  }),
  component: Login,
})

function Login() {
  const { error, invite, next } = Route.useSearch()
  const providers = Route.useLoaderData()
  const destination = invite ? `/invitations/${invite}` : next
  const [message, setMessage] = useState(error ? 'Sign-in wasn’t completed. Please try again.' : '')
  const [pending, setPending] = useState('')
  async function signIn(provider: 'google' | 'github') {
    setPending(provider)
    setMessage('')
    try {
      const result = await authClient.signIn.social({
        provider,
        callbackURL: destination ?? '/',
        newUserCallbackURL: destination ?? '/onboarding',
        errorCallbackURL: invite
          ? `/login?invite=${invite}`
          : next
            ? `/login?next=${encodeURIComponent(next)}`
            : '/login',
      })
      if (!result.error) return
      setMessage(
        result.error.status === 503
          ? 'Sign-in is unavailable right now. Please try again later.'
          : 'Couldn’t sign in. Please try again.',
      )
    } catch {
      setMessage('Check your connection and try again.')
    }
    setPending('')
  }
  return (
    <AccountPage
      title="Welcome to Open Board"
      subtitle={
        invite || next?.startsWith('/shared/')
          ? 'Sign in with the email address on your invitation.'
          : next === '/agents/authorize'
            ? 'Sign in to review the agent’s access request.'
            : next
              ? 'Sign in to open this board.'
              : 'Sign in or create an account to get started.'
      }
    >
      <div className="space-y-3">
        {!providers.length && (
          <p role="alert" className="rounded-xl bg-soft p-4 text-center leading-relaxed text-muted">
            Sign-in isn’t configured. Ask the person running Open Board to connect Google or GitHub.
          </p>
        )}
        {providers.map((provider) => (
          <Button
            key={provider}
            disabled={!!pending}
            variant={provider === 'google' ? 'secondary' : 'primary'}
            onClick={() => void signIn(provider)}
            className={`h-11 w-full gap-2.5 rounded-full text-sm font-medium shadow-sm active:translate-y-px ${provider === 'github' ? 'bg-[#202124] enabled:hover:bg-black' : 'enabled:hover:border-stone-400'}`}
          >
            {provider === 'google' ? <Google /> : <GitHub />}
            {pending === provider
              ? 'Connecting…'
              : `Continue with ${provider === 'google' ? 'Google' : 'GitHub'}`}
          </Button>
        ))}
        {message && (
          <p role="alert" className="text-center text-danger">
            {message}
          </p>
        )}
      </div>
    </AccountPage>
  )
}

function Google() {
  return (
    <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24">
      <path
        fill="#4285F4"
        d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92a5.06 5.06 0 0 1-2.2 3.32v2.76h3.57c2.09-1.92 3.27-4.75 3.27-8.09Z"
      />
      <path
        fill="#34A853"
        d="M12 23c2.97 0 5.46-.98 7.29-2.66l-3.57-2.76c-.99.66-2.25 1.05-3.72 1.05-2.86 0-5.29-1.93-6.16-4.53H2.15v2.84A11 11 0 0 0 12 23Z"
      />
      <path fill="#FBBC05" d="M5.84 14.1a6.63 6.63 0 0 1 0-4.2V7.06H2.15a11 11 0 0 0 0 9.88Z" />
      <path
        fill="#EA4335"
        d="M12 5.37c1.62 0 3.07.56 4.21 1.65l3.15-3.15A10.57 10.57 0 0 0 12 1a11 11 0 0 0-9.85 6.06L5.84 9.9C6.71 7.3 9.14 5.37 12 5.37Z"
      />
    </svg>
  )
}
function GitHub() {
  return (
    <svg aria-hidden="true" width="20" height="20" viewBox="0 0 16 16" fill="currentColor">
      <path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82a7.65 7.65 0 0 1 4 0c1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.013 8.013 0 0 0 16 8c0-4.42-3.58-8-8-8Z" />
    </svg>
  )
}
