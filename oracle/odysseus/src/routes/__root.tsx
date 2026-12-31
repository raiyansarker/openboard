import {
  createRootRoute,
  HeadContent,
  Link,
  redirect,
  Scripts,
  useRouter,
} from '@tanstack/react-router'
import { useEffect, type ReactNode } from 'react'
import { Button, buttonStyle, CenterPage } from '../components/ui'
import { WorkspaceLayout } from '../components/workspace-layout'
import { boardPath } from '../domain/board-path'
import { accessState } from '../server/queries'
import styles from '../styles.css?url'

// Nothing is known about the visitor until the browser asks the API, so a route
// resolved anywhere else resolves as a guest. That is the shape every route
// tolerates for a signed-out visitor.
const unknown = { organizationId: null, navigation: null, viewer: null }

export const Route = createRootRoute({
  beforeLoad: async ({ location }) => {
    const path = location.pathname.replace(/\/+$/, '') || '/'
    if (/^\/public\/[^/]+$/.test(path)) return unknown
    // The shell is rendered before any of the browser's cookies exist: the API
    // is a different origin, so a server render has no session to read and used
    // to guess "guest" for a signed-in visitor. Answer nothing here and let the
    // browser, which does carry the session, resolve the route after hydration.
    if (typeof window === 'undefined') return unknown
    const { state: access, ...context } = await accessState()
    if (path.startsWith('/shared/') && boardPath(path)) {
      if (access === 'guest')
        throw redirect({ to: '/login', search: { next: path }, replace: true })
      return unknown
    }
    if (path === '/agents/authorize' && access === 'guest') {
      // Keep the OAuth request in this tab. Only a fixed local path travels through social login.
      if (location.searchStr) sessionStorage.setItem('openboard.agent.request', location.searchStr)
      throw redirect({ to: '/login', search: { next: path }, replace: true })
    }
    const invite = path.match(/^\/invitations\/([a-zA-Z0-9_-]{1,128})$/)?.[1]
    if (invite) {
      if (access === 'guest') throw redirect({ to: '/login', search: { invite }, replace: true })
      return context
    }
    const next = boardPath(path + location.searchStr) ?? boardPath(path)
    if (access === 'guest' && next)
      throw redirect({ to: '/login', search: { next }, replace: true })
    // A failed provider redirect without a board destination returns to /?login=…
    if (access === 'guest' && path === '/' && new URLSearchParams(location.searchStr).has('login'))
      throw redirect({ to: '/login', search: { error: 'failed' }, replace: true })
    const destination =
      access === 'guest' ? '/login' : access === 'onboarding' ? '/onboarding' : null
    if (destination && path !== destination) throw redirect({ to: destination, replace: true })
    if (!destination && (path === '/login' || path === '/onboarding'))
      throw redirect({ to: '/', replace: true })
    return context
  },
  headers: () => ({ 'Cache-Control': 'private, no-store' }),
  head: () => ({
    meta: [
      { charSet: 'utf-8' },
      { name: 'viewport', content: 'width=device-width, initial-scale=1' },
      { title: 'Open Board' },
      { name: 'theme-color', content: '#f3f3f0' },
    ],
    links: [
      { rel: 'icon', href: '/favicon.svg', type: 'image/svg+xml', sizes: 'any' },
      { rel: 'stylesheet', href: styles },
    ],
  }),
  component: Root,
  shellComponent: Document,
  notFoundComponent: () => (
    <CenterPage>
      <h1>Board not found</h1>
      <p>Check the link or ask an organization owner to confirm your access.</p>
      <Link className={buttonStyle()} to="/">
        Return to Open Board
      </Link>
    </CenterPage>
  ),
  errorComponent: ({ reset }) => (
    <CenterPage>
      <h1>Couldn’t open this board</h1>
      <p>Check your connection and try again.</p>
      <Button onClick={reset}>Try again</Button>
    </CenterPage>
  ),
})

function Root() {
  const router = useRouter()
  // The markup arrived from a shell rendered without the browser's cookies, so
  // the route was resolved without a session. Resolve it again now that the
  // cookie can travel, and let the guards decide who this visitor is.
  useEffect(() => {
    void router.invalidate()
  }, [router])
  return <WorkspaceLayout />
}

function Document({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <head>
        <HeadContent />
      </head>
      <body>
        {children}
        <Scripts />
      </body>
    </html>
  )
}
