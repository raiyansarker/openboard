import { env } from 'cloudflare:workers'
import { drizzle } from 'drizzle-orm/d1'
import type { ZodType } from 'zod'
import { createBoard, directory, loadBoard, loadComments } from '../db/boards'
import { boardCommand, createBoardInput, id } from '../domain/commands'

function json(value: unknown, status = 200) {
  return Response.json(value, { status, headers: { 'Cache-Control': 'no-store' } })
}

function sameOrigin(request: Request) {
  const origin = request.headers.get('Origin')
  return !origin || origin === new URL(request.url).origin
}

async function parse<T>(request: Request, schema: ZodType<T>): Promise<Response | T> {
  if (!sameOrigin(request)) return json({ error: 'Unexpected origin.' }, 403)
  if (request.headers.get('content-type')?.split(';')[0]?.trim() !== 'application/json') {
    return json({ error: 'Expected JSON.' }, 415)
  }
  const limit = 128 * 1024
  if (Number(request.headers.get('content-length')) > limit) {
    return json({ error: 'Request too large.' }, 413)
  }
  let body = ''
  let bytes = 0
  const decoder = new TextDecoder()
  const reader = request.body?.getReader()
  if (!reader) return json({ error: 'Expected a request body.' }, 400)
  while (true) {
    const { value, done } = await reader.read()
    if (done) break
    bytes += value.byteLength
    if (bytes > limit) {
      await reader.cancel()
      return json({ error: 'Request too large.' }, 413)
    }
    body += decoder.decode(value, { stream: true })
  }
  body += decoder.decode()
  try {
    const result = schema.safeParse(JSON.parse(body))
    if (result.success) return result.data
    return json({ error: result.error.issues[0]?.message ?? 'Invalid request.' }, 400)
  } catch {
    return json({ error: 'Invalid JSON.' }, 400)
  }
}

export async function listBoards() {
  return json(await directory(drizzle(env.DB)))
}

export async function newBoard(request: Request) {
  const input = await parse(request, createBoardInput)
  if (input instanceof Response) return input
  return json(await createBoard(drizzle(env.DB), input), 201)
}

export async function readBoard(boardId: string) {
  const snapshot = id.safeParse(boardId).success ? await loadBoard(drizzle(env.DB), boardId) : null
  return snapshot ? json(snapshot) : json({ error: 'Board not found.' }, 404)
}

export async function changeBoard(request: Request, boardId: string) {
  if (!id.safeParse(boardId).success) return json({ error: 'Board not found.' }, 404)
  const command = await parse(request, boardCommand)
  if (command instanceof Response) return command
  const result = await env.BOARD_ROOMS.getByName(boardId).apply(boardId, command)
  if ('error' in result) return json({ error: result.error }, result.status)
  return json(result.event)
}

export function connect(request: Request, boardId: string) {
  if (!id.safeParse(boardId).success) return json({ error: 'Board not found.' }, 404)
  if (!sameOrigin(request)) return json({ error: 'Unexpected origin.' }, 403)
  if (request.headers.get('Upgrade')?.toLowerCase() !== 'websocket') {
    return json({ error: 'Expected a WebSocket upgrade.' }, 426)
  }
  const url = new URL(request.url)
  url.searchParams.set('board', boardId)
  return env.BOARD_ROOMS.getByName(boardId).fetch(new Request(url, request))
}

export async function readComments(request: Request, boardId: string, cardId: string) {
  const before = new URL(request.url).searchParams.get('before')
  if (before !== null && (!Number.isSafeInteger(Number(before)) || Number(before) < 1)) {
    return json({ error: 'Invalid comment cursor.' }, 400)
  }
  if (id.safeParse(boardId).success && id.safeParse(cardId).success) {
    const result = await loadComments(
      drizzle(env.DB),
      boardId,
      cardId,
      before ? Number(before) : undefined,
    )
    if (result) return json(result)
  }
  return json({ error: 'Card not found.' }, 404)
}
