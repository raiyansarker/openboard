import { createFileRoute } from '@tanstack/react-router'
import { changeBoard, readBoard } from '../server/api'

export const Route = createFileRoute('/api/boards/$boardId')({
  server: {
    handlers: {
      GET: ({ params }) => readBoard(params.boardId),
      POST: ({ request, params }) => changeBoard(request, params.boardId),
    },
  },
})
