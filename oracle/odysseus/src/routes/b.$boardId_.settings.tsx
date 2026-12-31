import { createFileRoute, notFound } from '@tanstack/react-router'
import { BoardSwitch } from '../components/board-access'
import { BoardSettings } from '../components/board-settings'
import { boardSnapshot } from '../server/queries'

export const Route = createFileRoute('/b/$boardId_/settings')({
  loader: async ({ params }) => {
    const state = await boardSnapshot({ data: params.boardId })
    if (!state) throw notFound()
    return state
  },
  head: ({ loaderData }) => ({
    meta: [
      {
        title:
          loaderData && 'board' in loaderData
            ? `${loaderData.board.title} design · Open Board`
            : 'Open Board',
      },
    ],
  }),
  component: SettingsRoute,
})

function SettingsRoute() {
  const initial = Route.useLoaderData()
  if ('switchTo' in initial) return <BoardSwitch organization={initial.switchTo} />
  return <BoardSettings key={initial.board.id} initial={initial} />
}
