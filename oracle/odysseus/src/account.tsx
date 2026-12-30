import {
  MutationCache,
  QueryCache,
  QueryClient,
  QueryClientProvider,
  useMutation,
  useQuery,
} from '@tanstack/react-query'
import { Link, Outlet, useLocation } from '@tanstack/react-router'
import { createContext, useContext, useState } from 'react'
import { api, Unauthorized, type Session } from './api'

const Account = createContext<Session | null>(null)
export function useAccount() {
  const account = useContext(Account)
  if (!account) throw new Error('Missing session')
  return account
}

function client() {
  function handle(error: Error) {
    if (error instanceof Unauthorized) window.location.replace(location.pathname)
  }
  return new QueryClient({
    queryCache: new QueryCache({ onError: handle }),
    mutationCache: new MutationCache({ onError: handle }),
    // Keep unsent input in the form instead of queuing writes across a
    // session or organization switch while the browser is offline.
    defaultOptions: {
      queries: { retry: false, staleTime: 10000 },
      mutations: { networkMode: 'always' },
    },
  })
}

export function AccountGate() {
  const [cache] = useState(client)
  return (
    <QueryClientProvider client={cache}>
      <SessionGate />
    </QueryClientProvider>
  )
}

function SessionGate() {
  const session = useQuery({
    queryKey: ['session'],
    queryFn: async () => {
      try {
        return await api<Session>('session')
      } catch (error) {
        if (error instanceof Unauthorized) return null
        throw error
      }
    },
    refetchOnWindowFocus: 'always',
  })
  if (session.isPending) return <main role="status">Opening OpenBoard…</main>
  if (session.error)
    return (
      <main>
        <p role="alert">{session.error.message}</p>
        <button onClick={() => session.refetch()}>Retry</button>
      </main>
    )
  if (!session.data) return <SignIn />
  return <Workspace key={session.data.id} user={session.data} />
}

// A new session gets a fresh cache, including after sign-in in another tab.
function Workspace({ user }: { user: Session }) {
  const [cache] = useState(client)
  const logout = useMutation({
    mutationFn: () => api('logout', {}),
    onSuccess: () =>
      window.location.replace(
        location.pathname.startsWith('/invitations/') ? location.pathname : '/',
      ),
  })
  return (
    <Account.Provider value={user}>
      <QueryClientProvider client={cache}>
        <header className="topbar">
          <Link className="brand" to="/">
            <img src="/favicon.svg" width="28" height="28" alt="" /> OpenBoard
          </Link>
          <span className="account-name" title={user.email}>
            {user.name}
          </span>
          <button className="quiet" disabled={logout.isPending} onClick={() => logout.mutate()}>
            Sign out
          </button>
        </header>
        {logout.error && <p role="alert">{logout.error.message}</p>}
        <Outlet />
      </QueryClientProvider>
    </Account.Provider>
  )
}

function SignIn() {
  const path = useLocation({ select: (location) => location.pathname })
  const issue = useLocation({
    select: (location) => new URLSearchParams(location.searchStr).get('login'),
  })
  const providers = useQuery({
    queryKey: ['providers'],
    queryFn: () => api<string[]>('auth/providers'),
  })
  return (
    <main className="login">
      <img src="/favicon.svg" alt="" width="52" height="52" />
      <h1>Sign in to OpenBoard</h1>
      {path.startsWith('/invitations/') && (
        <p>Use the email address that received the invitation.</p>
      )}
      {issue && (
        <p role="alert">
          {issue === 'unverified'
            ? 'Verify your email with your provider first.'
            : issue === 'existing'
              ? 'Sign in with the provider you used originally.'
              : 'Sign-in failed. Please try again.'}
        </p>
      )}
      {providers.isPending && <p role="status">Loading sign-in options…</p>}
      {providers.error && (
        <button onClick={() => providers.refetch()}>Retry sign-in options</button>
      )}
      {providers.data?.map((provider) => (
        <a
          key={provider}
          href={'/api/auth/' + provider + '/redirect?next=' + encodeURIComponent(path)}
        >
          Continue with {provider === 'github' ? 'GitHub' : 'Google'}
        </a>
      ))}
      {providers.data?.length === 0 && <p>Sign-in is unavailable. No provider is configured.</p>}
    </main>
  )
}
