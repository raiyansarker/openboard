import { createRootRoute, HeadContent, Link, Scripts } from '@tanstack/react-router'
import { AccountGate } from '../account'
import '../styles.css'

export const Route = createRootRoute({
  head: () => ({
    meta: [
      { charSet: 'utf-8' },
      { name: 'viewport', content: 'width=device-width, initial-scale=1' },
      { name: 'referrer', content: 'no-referrer' },
      { title: 'OpenBoard' },
    ],
    links: [{ rel: 'icon', href: '/favicon.svg' }],
  }),
  shellComponent: ({ children }) => (
    <html lang="en">
      <head>
        <HeadContent />
      </head>
      <body>
        {children}
        <Scripts />
      </body>
    </html>
  ),
  component: AccountGate,
  notFoundComponent: () => (
    <main>
      <h1>Page not found</h1>
      <Link to="/">All boards</Link>
    </main>
  ),
})
