import handler from '@tanstack/react-start/server-entry'
import { authHandler, workspaceAccess } from './server/auth'
import { json } from './server/uploads'

export { BoardRoom } from './server/board-room'

export default {
  async fetch(request: Request, env: Env) {
    // Better Auth owns /api/auth/*, including the OAuth callbacks, and
    // needs the raw env for its bindings and credentials.
    const path = new URL(request.url).pathname
    if (path.startsWith('/api/auth/')) {
      return authHandler(request, env)
    }
    if (path.toLowerCase().startsWith('/api/')) {
      const access = await workspaceAccess(request, env)
      if (access === 'guest') return json({ error: 'Sign in to continue.' }, 401)
      if (access === 'onboarding') return json({ error: 'An organization is required.' }, 403)
    }
    return handler.fetch(request)
  },
} satisfies ExportedHandler<Env>
