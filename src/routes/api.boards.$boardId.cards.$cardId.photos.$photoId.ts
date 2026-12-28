import { createFileRoute } from '@tanstack/react-router'
import { readPhoto } from '../server/api'

export const Route = createFileRoute('/api/boards/$boardId/cards/$cardId/photos/$photoId')({
  server: {
    handlers: {
      GET: ({ params }) => readPhoto(params.boardId, params.cardId, params.photoId),
    },
  },
})
