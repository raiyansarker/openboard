import { createFileRoute, notFound } from '@tanstack/react-router'
import { BoardSettings } from '../components/board-settings'
import { boardSnapshot } from '../server/queries'

export const Route = createFileRoute('/b/$boardId_/settings')({
  loader: async ({ params }) => {
    const state = await boardSnapshot({ data: params.boardId })
    if (!state) throw notFound()
    return state
  },
  head: ({ loaderData }) => ({
    meta: [{ title: loaderData ? `${loaderData.board.title} design · OpenBoard` : 'OpenBoard' }],
  }),
  component: SettingsRoute,
})

function SettingsRoute() {
  const initial = Route.useLoaderData()
  return <BoardSettings key={initial.board.id} initial={initial} />
}
