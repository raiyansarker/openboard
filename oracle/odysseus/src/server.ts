import { deliverDigests } from './server/notification-mail'
import { workspaceLive } from './server/workspace-live'
import handler from '@tanstack/react-start/server-entry'
import { authHandler, workspaceAccess } from './server/auth'
import { json } from './server/uploads'

export { InboxRoom } from './server/inbox-room'
export { BoardRoom } from './server/board-room'

export default {
  async scheduled(_event, env) {
    await deliverDigests(env)
  },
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
      if (path === '/api/inbox/live' || path === '/api/workspace/live') {
        const url = new URL(request.url)
        if (
          request.method !== 'GET' ||
          request.headers.get('Upgrade')?.toLowerCase() !== 'websocket' ||
          request.headers.get('Origin') !== url.origin ||
          url.searchParams.get('member') !== access.memberId
        )
          return json({ error: 'Invalid inbox subscription.' }, 403)
        if (path === '/api/workspace/live') return workspaceLive(env, access)
        const headers = new Headers(request.headers)
        headers.set('x-session', access.sessionId)
        return env.INBOX_ROOMS.getByName(access.memberId).fetch(new Request(request, { headers }))
      }
    }
    return handler.fetch(request)
  },
} satisfies ExportedHandler<Env>
