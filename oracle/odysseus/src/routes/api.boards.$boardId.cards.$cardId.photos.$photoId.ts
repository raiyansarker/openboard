import { createFileRoute } from '@tanstack/react-router'
import { readPhoto } from '../server/photos'

export const Route = createFileRoute('/api/boards/$boardId/cards/$cardId/photos/$photoId')({
  server: {
    handlers: {
      GET: ({ request, params }) =>
        readPhoto(request, params.boardId, params.cardId, params.photoId),
    },
  },
})
