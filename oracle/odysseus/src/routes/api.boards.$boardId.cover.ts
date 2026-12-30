import { createFileRoute } from '@tanstack/react-router'
import { readCover } from '../server/photos'

export const Route = createFileRoute('/api/boards/$boardId/cover')({
  server: {
    handlers: {
      GET: ({ request, params }) => readCover(request, params.boardId),
    },
  },
})
