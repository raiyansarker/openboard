import { createFileRoute } from '@tanstack/react-router'
import { connect } from '../server/api'

export const Route = createFileRoute('/api/boards/$boardId/live')({
  server: {
    handlers: { GET: ({ request, params }) => connect(request, params.boardId) },
  },
})
