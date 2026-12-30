import { createRootRoute, HeadContent, Link, redirect, Scripts } from '@tanstack/react-router'
import type { ReactNode } from 'react'
import { Button, buttonStyle, CenterPage } from '../components/ui'
import { WorkspaceLayout } from '../components/workspace-layout'
import { boardPath } from '../domain/board-path'
import { accessState } from '../client/queries'
import styles from '../styles.css?url'

export const Route = createRootRoute({
  beforeLoad: async ({ location }) => {
    const path = location.pathname.replace(/\/+$/, '') || '/'
    if (/^\/public\/[^/]+$/.test(path))
      return { organizationId: null, navigation: null, viewer: null }
    const { state: access, ...context } = await accessState()
    if (access === 'guest' && path === '/') {
      const error = new URLSearchParams(location.searchStr).get('login')
      if (error) throw redirect({ to: '/login', search: { error }, replace: true })
      return context
    }
    if (path.startsWith('/shared/') && boardPath(path)) {
      if (access === 'guest')
        throw redirect({ to: '/login', search: { next: path }, replace: true })
      return { organizationId: null, navigation: null, viewer: null }
    }
    const invite = path.match(/^\/invitations\/([a-zA-Z0-9_-]{1,128})$/)?.[1]
    if (invite) {
      if (access === 'guest') throw redirect({ to: '/login', search: { invite }, replace: true })
      return context
    }
    const next = boardPath(path + location.searchStr) ?? boardPath(path)
    if (access === 'guest' && next)
      throw redirect({ to: '/login', search: { next }, replace: true })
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
      { title: 'OpenBoard' },
      { name: 'theme-color', content: '#f3f3f0' },
    ],
    links: [
      { rel: 'icon', href: '/favicon.svg', type: 'image/svg+xml', sizes: 'any' },
      { rel: 'stylesheet', href: styles },
    ],
  }),
  component: WorkspaceLayout,
  shellComponent: Document,
  notFoundComponent: () => (
    <CenterPage>
      <h1>Board not found</h1>
      <p>Check the link or ask an organization owner to confirm your access.</p>
      <Link className={buttonStyle()} to="/">
        Return to OpenBoard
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
