import { z } from 'zod'
import { id } from '../domain/commands'

const frame = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('subscribe'),
    key: z.uuid(),
    board: id.nullable(),
    since: z.int().nonnegative(),
  }),
  z.object({ type: z.literal('send'), key: z.uuid(), data: z.string().max(32768) }),
  z.object({ type: z.literal('close'), key: z.uuid() }),
])

// One downstream connection per browser. Each logical subscription still
// joins its own room with the authenticated session and independent cursor.
export function workspaceLive(env: Env, access: { memberId: string; sessionId: string }) {
  const [client, server] = Object.values(new WebSocketPair()) as [WebSocket, WebSocket]
  const rooms = new Map<string, { socket?: WebSocket }>()
  function send(key: string, event: object) {
    if (server.readyState === WebSocket.OPEN) server.send(JSON.stringify({ key, ...event }))
  }
  function remove(key: string, code: number) {
    const entry = rooms.get(key)
    if (!entry) return
    rooms.delete(key)
    entry.socket?.close()
    send(key, { type: 'close', code })
  }
  async function subscribe(key: string, board: string | null, since: number) {
    if (rooms.has(key) || rooms.size >= 64) {
      send(key, { type: 'close', code: 1013 })
      return
    }
    const entry: { socket?: WebSocket } = {}
    rooms.set(key, entry)
    const url = new URL('https://room.internal/live')
    if (board) {
      url.searchParams.set('member', access.memberId)
      url.searchParams.set('board', board)
      url.searchParams.set('since', String(since))
    }
    const request = new Request(url, {
      headers: {
        Upgrade: 'websocket',
        [board ? 'x-openboard-session' : 'x-session']: access.sessionId,
      },
    })
    try {
      const response = board
        ? await env.BOARD_ROOMS.getByName(board).fetch(request)
        : await env.INBOX_ROOMS.getByName(access.memberId).fetch(request)
      const ws = response.webSocket
      if (!ws) {
        if (rooms.get(key) === entry) remove(key, 1008)
        return
      }
      ws.accept()
      if (rooms.get(key) !== entry) {
        ws.close()
        return
      }
      entry.socket = ws
      ws.addEventListener('message', (event) => {
        if (rooms.get(key) === entry) send(key, { type: 'message', data: event.data })
      })
      ws.addEventListener('close', (event) => {
        if (rooms.get(key) === entry) remove(key, event.code)
      })
      ws.addEventListener('error', () => {
        if (rooms.get(key) === entry) remove(key, 1011)
      })
      send(key, { type: 'open' })
    } catch {
      if (rooms.get(key) === entry) remove(key, 1011)
    }
  }
  server.accept()
  server.addEventListener('message', (event) => {
    if (typeof event.data !== 'string' || event.data.length > 65536) {
      server.close(1009, 'Invalid frame')
      return
    }
    let value: unknown
    try {
      value = JSON.parse(event.data)
    } catch {
      server.close(1003, 'Invalid JSON')
      return
    }
    const parsed = frame.safeParse(value)
    if (!parsed.success) {
      server.close(1008, 'Invalid channel')
      return
    }
    const f = parsed.data
    if (f.type === 'subscribe') return subscribe(f.key, f.board, f.since)
    if (f.type === 'close') return remove(f.key, 1000)
    const socket = rooms.get(f.key)?.socket
    if (socket?.readyState === WebSocket.OPEN) socket.send(f.data)
  })
  function shutdown() {
    for (const { socket } of rooms.values()) socket?.close()
    rooms.clear()
  }
  server.addEventListener('close', shutdown)
  server.addEventListener('error', shutdown)
  return new Response(null, { status: 101, webSocket: client })
}
