import { DurableObject } from 'cloudflare:workers'
import { and, eq, gt, sql } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/d1'
import { z } from 'zod'
import { trimChat, verifiedMentions } from '../domain/chat-mentions'
import { mentionNames } from '../db/mentions'
import { findBoard } from '../db/boards'
import { type Notice, prepareNotices } from '../db/notifications'
import { signalInboxes } from './inbox-room'
import { deliverNotifications } from './notification-mail'
import { BoardError, mutate } from '../db/mutate'
import { boards, member, session, user } from '../db/schema'
import type { Command } from '../domain/commands'
import {
  avatarColor,
  type BoardEvent,
  boardName,
  type ChatMessage,
  type ChatMention,
  type Participant,
  type RoomMessage,
} from '../domain/model'
import { can } from '../domain/permissions'
import type { PhotoUpload } from '../domain/rich-text'
import { canReplay } from '../domain/sync'
import { canEditAsGuest } from '../domain/guests'
import { guestActor } from './guest-scope'
import { activeMembershipId } from './membership'

const historySize = 100
// Chat is a side channel for people who are here now, so it keeps a short
// rolling window in the room's own storage instead of the board tables.
const chatSize = 60
const chatInterval = 500

const mentionRanges = z
  .array(
    z.object({
      memberId: z.string().min(1).max(128),
      start: z.int().nonnegative(),
      end: z.int().positive(),
    }),
  )
  .max(250)

function readChat(data: string) {
  if (!data.includes('chat')) return
  let parsed: unknown
  try {
    parsed = JSON.parse(data)
  } catch {
    return
  }
  if (typeof parsed !== 'object' || parsed === null) return
  const { type, text, mentions } = parsed as { type?: unknown; text?: unknown; mentions?: unknown }
  if (type !== 'chat' || typeof text !== 'string') return
  const ranges = mentionRanges.safeParse(mentions ?? [])
  const chat = trimChat(text, ranges.success ? ranges.data : [])
  return chat.text ? chat : undefined
}
type Result = { event: BoardEvent } | { error: string; status: number }

export class BoardRoom extends DurableObject<Env> {
  // Flood guard, per socket. Hibernation clears it, which only relaxes a limit.
  private chatAt = new Map<WebSocket, number>()

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env)
    ctx.storage.sql.exec(
      'CREATE TABLE IF NOT EXISTS events (revision INTEGER PRIMARY KEY, message TEXT NOT NULL)',
    )
    ctx.storage.sql.exec(
      'CREATE TABLE IF NOT EXISTS chat (id TEXT PRIMARY KEY, member_id TEXT NOT NULL, name TEXT NOT NULL, color TEXT NOT NULL, text TEXT NOT NULL, at INTEGER NOT NULL)',
    )
    // Upgrade existing rooms in place, keeping all pre-mention messages.
    if (
      !ctx.storage.sql
        .exec('PRAGMA table_info(chat)')
        .toArray()
        .some((column) => column.name === 'mentions')
    ) {
      ctx.storage.sql.exec('ALTER TABLE chat ADD COLUMN mentions TEXT')
    }
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'))
  }

  // D1 awaits would otherwise allow two writers to read the same neighbors.
  apply(
    boardId: string,
    sessionId: string,
    command: Command,
    files: PhotoUpload[] = [],
    guestKey?: string,
  ): Promise<Result> {
    if (!this.ctx.id.equals(this.env.BOARD_ROOMS.idFromName(boardId))) {
      throw new Error('Board room mismatch')
    }
    return this.ctx.blockConcurrencyWhile(async (): Promise<Result> => {
      try {
        const db = drizzle(this.env.DB)
        const {
          sockets,
          viewer: member,
          role,
        } = await this.roomMembers(boardId, guestKey ? undefined : sessionId)
        const guest = guestKey ? await guestActor(db, boardId, guestKey, sessionId) : undefined
        const viewer = guestKey ? guest?.person : member
        if (!viewer) return { error: 'Board not found.', status: 404 }
        const allowed = guest
          ? !files.length && canEditAsGuest(guest.role, command)
          : can(role, command.type)
        if (!allowed) return { error: 'Action not permitted.', status: 403 }
        const mail: Notice[] = []
        const recipientsInApp: string[] = []
        const event = await mutate(db, boardId, command, viewer, files, mail, recipientsInApp)
        if (recipientsInApp.length) this.ctx.waitUntil(signalInboxes(this.env, recipientsInApp))
        if (mail.length) this.ctx.waitUntil(deliverNotifications(this.env, mail))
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
      const expectedMember = url.searchParams.get('member')
      if (!board || !viewer || !role || (expectedMember && expectedMember !== viewer.id))
        return new Response(null, { status: 404 })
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
      this.send(server, { type: 'chat', messages: this.chatHistory() })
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

  private chatHistory() {
    return this.ctx.storage.sql
      .exec<Omit<ChatMessage, 'mentions'> & { mentions: string | null }>(
        'SELECT id, member_id AS memberId, name, color, text, at, mentions FROM chat ORDER BY at DESC, rowid DESC LIMIT ?',
        chatSize,
      )
      .toArray()
      .toReversed()
      .map(({ mentions, ...message }) =>
        mentions
          ? Object.assign(message, { mentions: JSON.parse(mentions) as ChatMention[] })
          : message,
      )
  }

  private async resolveMentions(boardId: string, text: string, ranges: ChatMention[]) {
    if (!ranges.length) return []
    const names = await mentionNames(
      drizzle(this.env.DB),
      boardId,
      ranges.map((hit) => hit.memberId),
    )
    return verifiedMentions(text, ranges, names)
  }

  // Ping/pong is handled by the hibernation API and board writes use the HTTP
  // API, so a chat frame is the only other thing the room accepts.
  async webSocketMessage(ws: WebSocket, data: string | ArrayBuffer) {
    const chat = typeof data === 'string' ? readChat(data) : undefined
    const attachment = ws.deserializeAttachment()
    if (
      !chat ||
      typeof attachment?.sessionId !== 'string' ||
      typeof attachment.boardId !== 'string'
    ) {
      ws.close(1008, 'Unexpected message')
      return
    }
    const now = Date.now()
    const last = this.chatAt.get(ws) ?? 0
    if (now - last < chatInterval) return
    this.chatAt.set(ws, now)
    const mentions = await this.resolveMentions(attachment.boardId, chat.text, chat.mentions)
    // Recheck membership on every message rather than trusting a cached socket.
    const { sockets } = await this.roomMembers(attachment.boardId, attachment.sessionId)
    const person = sockets.get(ws)
    if (!person) return
    const message: ChatMessage = {
      id: crypto.randomUUID(),
      memberId: person.id,
      name: person.name,
      color: person.color,
      text: chat.text,
      ...(mentions.length ? { mentions } : {}),
      at: now,
    }
    const { sql } = this.ctx.storage
    sql.exec(
      'INSERT INTO chat (id, member_id, name, color, text, at, mentions) VALUES (?, ?, ?, ?, ?, ?, ?)',
      message.id,
      message.memberId,
      message.name,
      message.color,
      message.text,
      message.at,
      mentions.length ? JSON.stringify(mentions) : null,
    )
    sql.exec(
      'DELETE FROM chat WHERE id NOT IN (SELECT id FROM chat ORDER BY at DESC, rowid DESC LIMIT ?)',
      chatSize,
    )
    if (mentions.length) {
      this.ctx.waitUntil(
        this.notifyChat(attachment.boardId, person, mentions).catch(() =>
          console.error('Could not record chat mentions'),
        ),
      )
    }
    const frame: RoomMessage = { type: 'chat', message }
    for (const open of sockets.keys()) this.send(open, frame)
  }

  private async notifyChat(boardId: string, actor: Participant, mentions: ChatMention[]) {
    const db = drizzle(this.env.DB)
    const { writes, mail, recipientsInApp } = await prepareNotices(db, boardId, actor, [
      { kind: 'chat', recipients: mentions.map((hit) => hit.memberId) },
    ])
    const [first, ...rest] = writes
    if (first) await db.batch([first, ...rest])
    await signalInboxes(this.env, recipientsInApp)
    if (mail.length) await deliverNotifications(this.env, mail)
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
