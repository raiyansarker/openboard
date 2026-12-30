import { createFileRoute } from '@tanstack/react-router'
import { manageGuests } from '../server/board-guests'

export const Route = createFileRoute('/api/boards/$boardId/guests')({
  server: {
    handlers: {
      GET: ({ request, params }) => manageGuests(request, params.boardId),
      POST: ({ request, params }) => manageGuests(request, params.boardId),
    },
  },
})
