import { DurableObject } from 'cloudflare:workers'
import { and, eq, gt, sql } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/d1'
import { member, session } from '../db/schema'
import { can } from '../domain/permissions'
import { activeMembershipId } from './membership'

// One room per membership. Only a hint crosses the wire. The feed and
// unread count still require a fresh, authenticated workspace request.
export class InboxRoom extends DurableObject<Env> {
  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env)
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'))
  }

  override async fetch(request: Request) {
    const sessionId = request.headers.get('x-session')
    if (!sessionId || request.headers.get('Upgrade')?.toLowerCase() !== 'websocket')
      return new Response(null, { status: 400 })
    const [client, server] = Object.values(new WebSocketPair()) as [WebSocket, WebSocket]
    this.ctx.acceptWebSocket(server)
    server.serializeAttachment(sessionId)
    return new Response(null, { status: 101, webSocket: client })
  }

  async invalidate(memberId: string) {
    const sockets = this.ctx.getWebSockets()
    if (!sockets.length || !this.ctx.id.equals(this.env.INBOX_ROOMS.idFromName(memberId))) return
    const ids = [...new Set(sockets.map((ws) => ws.deserializeAttachment() as string))]
    const rows = await drizzle(this.env.DB)
      .select({ id: session.id, role: member.role })
      .from(session)
      .innerJoin(
        member,
        eq(member.id, activeMembershipId(session.userId, session.activeOrganizationId)),
      )
      .where(
        and(
          eq(member.id, memberId),
          gt(session.expiresAt, new Date()),
          sql`${session.id} in (select value from json_each(${JSON.stringify(ids)}))`,
        ),
      )
    const allowed = new Set(rows.filter((r) => can(r.role, 'board.read')).map((r) => r.id))
    for (const ws of sockets) {
      if (ws.readyState !== WebSocket.OPEN) continue
      if (!allowed.has(ws.deserializeAttachment())) ws.close(1008, 'Access expired')
      else ws.send('changed')
    }
  }
  override async webSocketMessage(ws: WebSocket) {
    ws.close(1008, 'Read only')
  }
  override async webSocketClose(ws: WebSocket, code: number, reason: string) {
    ws.close(code, reason)
  }
}

export async function signalInboxes(env: Env, recipients: string[]) {
  await Promise.all(
    [...new Set(recipients)].map(async (id) => {
      try {
        await env.INBOX_ROOMS.getByName(id).invalidate(id)
      } catch {
        console.error('Could not refresh an inbox')
      }
    }),
  )
}
