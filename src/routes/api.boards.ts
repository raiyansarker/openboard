import { createFileRoute } from '@tanstack/react-router'
import { listBoards, newBoard } from '../server/api'

export const Route = createFileRoute('/api/boards')({
  server: {
    handlers: {
      GET: () => listBoards(),
      POST: ({ request }) => newBoard(request),
    },
  },
})
