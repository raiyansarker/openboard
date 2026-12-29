import { DurableObject } from 'cloudflare:workers'
import { and, eq, gt, sql } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/d1'
import { findBoard } from '../db/boards'
import { BoardError, mutate } from '../db/mutate'
import { boards, member, session, user } from '../db/schema'
import type { Command } from '../domain/commands'
import {
  avatarColor,
  type BoardEvent,
  boardName,
  type Participant,
  type RoomMessage,
} from '../domain/model'
import { can } from '../domain/permissions'
import type { PhotoUpload } from '../domain/rich-text'
import { canReplay } from '../domain/sync'
import { activeMembershipId } from './membership'

const historySize = 100
type Result = { event: BoardEvent } | { error: string; status: number }

export class BoardRoom extends DurableObject<Env> {
  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env)
    ctx.storage.sql.exec(
      'CREATE TABLE IF NOT EXISTS events (revision INTEGER PRIMARY KEY, message TEXT NOT NULL)',
    )
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'))
  }

  // D1 awaits would otherwise allow two writers to read the same neighbors.
  apply(
    boardId: string,
    sessionId: string,
    command: Command,
    files: PhotoUpload[] = [],
  ): Promise<Result> {
    if (!this.ctx.id.equals(this.env.BOARD_ROOMS.idFromName(boardId))) {
      throw new Error('Board room mismatch')
    }
    return this.ctx.blockConcurrencyWhile(async (): Promise<Result> => {
      try {
        const { sockets, viewer, role } = await this.roomMembers(boardId, sessionId)
        if (!viewer) return { error: 'Board not found.', status: 404 }
        if (!can(role, command.type)) return { error: 'Action not permitted.', status: 403 }
        const event = await mutate(drizzle(this.env.DB), boardId, command, viewer, files)
        const message = JSON.stringify(event)
        const { revision } = event.board
        const deleted = event.change.kind === 'board.delete'
        // This log is a bounded replay cache. A gap always falls back to D1.
        try {
          const { sql } = this.ctx.storage
          if (deleted) {
            sql.exec('DELETE FROM events')
          } else {
            sql.exec('INSERT OR REPLACE INTO events VALUES (?, ?)', revision, message)
            sql.exec('DELETE FROM events WHERE revision <= ?', revision - historySize)
          }
        } catch (error) {
          console.error('Could not persist replay history', error)
        }
        for (const ws of sockets.keys()) {
          this.send(ws, message)
          if (deleted) ws.close(1000, 'Board deleted')
        }
        return { event }
      } catch (error) {
        if (error instanceof BoardError) return { error: error.message, status: error.status }
        console.error('Board mutation failed', error)
        return { error: 'Could not save the change. Try again.', status: 500 }
      }
    })
  }

  fetch(request: Request) {
    const url = new URL(request.url)
    const boardId = url.searchParams.get('board')
    if (!boardId || !this.ctx.id.equals(this.env.BOARD_ROOMS.idFromName(boardId))) {
      return new Response(null, { status: 404 })
    }
    const since = Number(url.searchParams.get('since') ?? -1)
    // Join the room and catch up under the same gate as broadcasts. No event can
    // slip between the revision check and socket registration.
    return this.ctx.blockConcurrencyWhile(async () => {
      const sessionId = request.headers.get('x-openboard-session')
      if (!sessionId) return new Response(null, { status: 404 })
      const [board, { sockets, viewer, role }] = await Promise.all([
        findBoard(drizzle(this.env.DB), boardId),
        this.roomMembers(boardId, sessionId),
      ])
      if (!board || !viewer || !role) return new Response(null, { status: 404 })
      const [client, server] = Object.values(new WebSocketPair()) as [WebSocket, WebSocket]
      this.ctx.acceptWebSocket(server)
      server.serializeAttachment({ sessionId, boardId, memberId: viewer.id, role })
      sockets.set(server, viewer)
      const { revision } = board
      const rows =
        Number.isSafeInteger(since) &&
        since >= 0 &&
        since < revision &&
        revision - since <= historySize
          ? this.ctx.storage.sql
              .exec<{ revision: number; message: string }>(
                'SELECT revision, message FROM events WHERE revision > ? ORDER BY revision',
                since,
              )
              .toArray()
          : []
      if (canReplay(since, revision, rows)) {
        for (const row of rows) this.send(server, row.message)
        this.send(server, { type: 'ready', revision })
      } else {
        this.send(server, { type: 'refresh' })
      }
      this.send(server, { type: 'access', memberId: viewer.id, role })
      this.presence(sockets)
      return new Response(null, { status: 101, webSocket: client })
    })
  }

  private send(ws: WebSocket, message: string | RoomMessage) {
    try {
      ws.send(typeof message === 'string' ? message : JSON.stringify(message))
    } catch {
      // One dropped connection must not block delivery to the rest of the room.
      ws.close(1011, 'Reconnect')
    }
  }

  // Resolve only sessions in this room, including the requester. A hibernated
  // socket retains its session ID but never grants access on its own.
  private async roomMembers(boardId: string, requester?: string, exclude?: WebSocket) {
    const clients = new Map<WebSocket, string>()
    const sessionIds = new Set<string>()
    if (requester) sessionIds.add(requester)
    for (const ws of this.ctx.getWebSockets()) {
      if (ws === exclude || ws.readyState !== 1) continue
      const id = ws.deserializeAttachment()?.sessionId
      if (typeof id !== 'string') {
        ws.close(1008, 'Access expired')
        continue
      }
      clients.set(ws, id)
      sessionIds.add(id)
    }
    const sockets = new Map<WebSocket, Participant>()
    if (!sessionIds.size) return { sockets, viewer: undefined }
    const rows = await drizzle(this.env.DB)
      .select({ sessionId: session.id, id: member.id, name: user.name, role: member.role })
      .from(session)
      .innerJoin(user, eq(user.id, session.userId))
      .innerJoin(
        member,
        eq(member.id, activeMembershipId(session.userId, session.activeOrganizationId)),
      )
      .innerJoin(boards, eq(boards.organizationId, member.organizationId))
      .where(
        and(
          eq(boards.id, boardId),
          // One bound value also works when a room has many connected tabs.
          sql`${session.id} in (select value from json_each(${JSON.stringify([...sessionIds])}))`,
          gt(session.expiresAt, new Date()),
        ),
      )
    const allowed = new Map<string, { person: Participant; role: string }>()
    for (const { sessionId, id, name, role } of rows) {
      if (can(role, 'board.read')) {
        allowed.set(sessionId, {
          person: { id, name: boardName(name), color: avatarColor(id) },
          role,
        })
      }
    }
    for (const [ws, id] of clients) {
      const access = allowed.get(id)
      if (!access) {
        ws.close(1008, 'Access expired')
        continue
      }
      sockets.set(ws, access.person)
      const previous = ws.deserializeAttachment()
      const {
        person: { id: memberId },
        role,
      } = access
      if (previous.role !== role || previous.memberId !== memberId) {
        ws.serializeAttachment({ sessionId: id, boardId, memberId, role })
        this.send(ws, { type: 'access', memberId, role })
      }
    }
    const access = requester ? allowed.get(requester) : undefined
    return { sockets, viewer: access?.person, role: access?.role }
  }

  private presence(sockets: Map<WebSocket, Participant>) {
    const people = new Map<string, Participant>()
    for (const person of sockets.values()) people.set(person.id, person)
    const message: RoomMessage = { type: 'presence', people: [...people.values()] }
    for (const ws of sockets.keys()) this.send(ws, message)
  }

  webSocketMessage(ws: WebSocket) {
    // Ping/pong is handled by the hibernation API. Writes use the HTTP API.
    ws.close(1008, 'Unexpected message')
  }

  async webSocketClose(ws: WebSocket) {
    ws.close()
    const boardId = ws.deserializeAttachment()?.boardId
    if (boardId) this.presence((await this.roomMembers(boardId, undefined, ws)).sockets)
  }

  webSocketError(ws: WebSocket) {
    return this.webSocketClose(ws)
  }
}
