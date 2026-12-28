import { createFileRoute, notFound } from '@tanstack/react-router'
import { BoardPage } from '../components/board'
import { boardSnapshot } from '../server/queries'

export const Route = createFileRoute('/b/$boardId')({
  loader: async ({ params }) => {
    const state = await boardSnapshot({ data: params.boardId })
    if (!state) throw notFound()
    return state
  },
  head: ({ loaderData }) => ({
    meta: [{ title: loaderData ? `${loaderData.board.title} · OpenBoard` : 'OpenBoard' }],
  }),
  component: BoardRoute,
})

function BoardRoute() {
  const initial = Route.useLoaderData()
  return <BoardPage key={initial.board.id} initial={initial} />
}
