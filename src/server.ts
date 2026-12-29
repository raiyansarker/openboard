import handler from '@tanstack/react-start/server-entry'
import { authHandler } from './server/auth'

export { BoardRoom } from './server/board-room'

export default {
  fetch(request: Request, env: Env) {
    // Better Auth owns /api/auth/*, including the OAuth callbacks, and
    // needs the raw env for its bindings and credentials.
    if (new URL(request.url).pathname.startsWith('/api/auth/')) {
      return authHandler(request, env)
    }
    return handler.fetch(request)
  },
} satisfies ExportedHandler<Env>
