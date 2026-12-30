import { createFileRoute, notFound } from '@tanstack/react-router'
import { SharedBoard } from '../components/shared-board'
import { CenterPage } from '../components/ui'
import { id } from '../domain/commands'
import { publicBoard } from '../server/public-board'

export const Route = createFileRoute('/public/$key')({
  loader: async ({ params }) => {
    if (!id.safeParse(params.key).success) throw notFound()
    const snapshot = await publicBoard({ data: params.key })
    if (!snapshot) throw notFound()
    return snapshot
  },
  headers: () => ({
    'Cache-Control': 'no-store',
    'Referrer-Policy': 'no-referrer',
    'X-Robots-Tag': 'noindex, nofollow',
  }),
  head: ({ loaderData }) => ({
    meta: [
      { title: loaderData ? `${loaderData.board.title} · OpenBoard` : 'OpenBoard' },
      { name: 'robots', content: 'noindex, nofollow' },
      { name: 'referrer', content: 'no-referrer' },
    ],
  }),
  notFoundComponent: () => (
    <CenterPage>
      <h1>Board unavailable</h1>
      <p>This public link is invalid or has been turned off.</p>
    </CenterPage>
  ),
  component: PublicView,
})

function PublicView() {
  const { key } = Route.useParams()
  return <SharedBoard key={key} link={key} snapshot={Route.useLoaderData()} />
}
