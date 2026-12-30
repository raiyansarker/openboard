import { createFileRoute } from '@tanstack/react-router'
import { readComments } from '../server/api'

export const Route = createFileRoute('/api/boards/$boardId/cards/$cardId/comments')({
  server: {
    handlers: {
      GET: ({ request, params }) => readComments(request, params.boardId, params.cardId),
    },
  },
})
