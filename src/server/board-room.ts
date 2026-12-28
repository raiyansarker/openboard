import { DurableObject } from 'cloudflare:workers'
import { drizzle } from 'drizzle-orm/d1'
import { findBoard } from '../db/boards'
import { BoardError, mutate } from '../db/mutate'
import type { Command } from '../domain/commands'
import { type BoardEvent, listColors, type Participant, type RoomMessage } from '../domain/model'
import type { PhotoUpload } from '../domain/rich-text'
import { canReplay } from '../domain/sync'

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
  apply(boardId: string, command: Command, files: PhotoUpload[] = []): Promise<Result> {
    if (!this.ctx.id.equals(this.env.BOARD_ROOMS.idFromName(boardId))) {
      throw new Error('Board room mismatch')
    }
    return this.ctx.blockConcurrencyWhile(async (): Promise<Result> => {
      try {
        const event = await mutate(drizzle(this.env.DB), boardId, command, files)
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
        for (const ws of this.ctx.getWebSockets()) {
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
      const board = await findBoard(drizzle(this.env.DB), boardId)
      if (!board) return new Response(null, { status: 404 })
      const [client, server] = Object.values(new WebSocketPair()) as [WebSocket, WebSocket]
      this.ctx.acceptWebSocket(server)
      server.serializeAttachment(identity(url))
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
      this.presence()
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

  private presence(exclude?: WebSocket) {
    const sockets = this.ctx.getWebSockets().filter((ws) => ws !== exclude && ws.readyState === 1)
    const people = new Map<string, Participant>()
    for (const ws of sockets) {
      const person = personOf(ws)
      if (person && !people.has(person.id)) people.set(person.id, person)
    }
    const message: RoomMessage = { type: 'presence', people: [...people.values()] }
    for (const ws of sockets) this.send(ws, message)
  }

  webSocketMessage(ws: WebSocket) {
    // Ping/pong is handled by the hibernation API. Writes use the HTTP API.
    ws.close(1008, 'Unexpected message')
  }

  webSocketClose(ws: WebSocket) {
    ws.close()
    this.presence(ws)
  }

  webSocketError(ws: WebSocket) {
    this.presence(ws)
  }
}

// Presence identity travels on the upgrade so it survives hibernation. The
// values only label a socket; there are no accounts behind them.
function identity(url: URL): Participant {
  const id = url.searchParams.get('id') ?? ''
  const color = url.searchParams.get('color') ?? ''
  return {
    id: id.length <= 64 && /^[\w-]+$/.test(id) ? id : crypto.randomUUID(),
    name: (url.searchParams.get('name') ?? '').trim().slice(0, 24) || 'Guest',
    color: (listColors as readonly string[]).includes(color)
      ? (color as Participant['color'])
      : 'gray',
  }
}

function personOf(ws: WebSocket): Participant | null {
  try {
    const person = ws.deserializeAttachment() as Participant | null
    return person?.id ? person : null
  } catch {
    return null
  }
}
