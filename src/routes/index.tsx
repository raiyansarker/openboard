import { createFileRoute, redirect } from '@tanstack/react-router'
import { Welcome } from '../components/boards'
import { recentBoardId } from '../server/queries'

export const Route = createFileRoute('/')({
  loader: async () => {
    const boardId = await recentBoardId()
    if (boardId) throw redirect({ to: '/b/$boardId', params: { boardId }, replace: true })
  },
  component: Welcome,
})
