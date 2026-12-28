import { createRootRoute, HeadContent, Link, Scripts } from '@tanstack/react-router'
import type { ReactNode } from 'react'
import { Button, buttonStyle, CenterPage } from '../components/ui'
import styles from '../styles.css?url'

export const Route = createRootRoute({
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
  shellComponent: Document,
  notFoundComponent: () => (
    <CenterPage>
      <h1>Board not found</h1>
      <p>The link may be incorrect or the board may have been deleted.</p>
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
