import { env } from 'cloudflare:workers'
import { and, eq } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/d1'
import type { ZodType } from 'zod'
import { createBoard, directory, loadBoard, loadComments } from '../db/boards'
import { cards, photos } from '../db/schema'
import { boardCommand, type Command, createBoardInput, id } from '../domain/commands'
import { type PhotoUpload, photosIn, type RichDocument } from '../domain/rich-text'
import { json, jsonLimit, parseUploads, readBody, uploadLimit } from './uploads'

function sameOrigin(request: Request) {
  const origin = request.headers.get('Origin')
  return !origin || origin === new URL(request.url).origin
}

function jsonType(request: Request) {
  return request.headers.get('content-type')?.split(';')[0]?.trim() === 'application/json'
}

function multipartType(request: Request) {
  return (
    request.headers.get('content-type')?.toLowerCase().startsWith('multipart/form-data') ?? false
  )
}

async function parseJson<T>(
  request: Request,
  schema: ZodType<T>,
  limit = jsonLimit,
): Promise<Response | T> {
  if (!sameOrigin(request)) return json({ error: 'Unexpected origin.' }, 403)
  if (!jsonType(request)) return json({ error: 'Expected JSON.' }, 415)
  const body = await readBody(request, limit)
  if (body instanceof Response) return body
  try {
    const result = schema.safeParse(JSON.parse(await body.text()))
    if (result.success) return result.data
    return json({ error: result.error.issues[0]?.message ?? 'Invalid request.' }, 400)
  } catch {
    return json({ error: 'Invalid JSON.' }, 400)
  }
}

/** The document a command would attach photos to, if it can carry any. */
function documentOf(command: Command): RichDocument | null {
  if (command.type === 'comment.create') return command.body
  if (command.type === 'card.update' && typeof command.fields.description === 'object') {
    return command.fields.description ?? null
  }
  return null
}

/**
 * A photo may only arrive with a document that references it, so a blob can never
 * be stored without the image node that points at it.
 */
function photoMismatch(command: Command, files: PhotoUpload[]) {
  if (!files.length) return null
  const document = documentOf(command)
  if (!document) return 'Photos can only be added to a card or a comment.'
  const referenced = new Set(photosIn(document).map((photo) => photo.attrs.id))
  return files.every((file) => referenced.has(file.id))
    ? null
    : 'A photo is missing from the document.'
}

async function parseCommand(
  request: Request,
): Promise<Response | { command: Command; files: PhotoUpload[] }> {
  if (!sameOrigin(request)) return json({ error: 'Unexpected origin.' }, 403)
  const upload = multipartType(request)
  if (!upload && !jsonType(request)) {
    return json({ error: 'Expected JSON or a photo upload.' }, 415)
  }
  const body = await readBody(request, upload ? uploadLimit : jsonLimit)
  if (body instanceof Response) return body

  let raw: string
  let files: PhotoUpload[] = []
  if (upload) {
    const parsed = await parseUploads(body, request.headers.get('content-type'))
    if (parsed instanceof Response) return parsed
    raw = parsed.body
    files = parsed.files
  } else {
    raw = await body.text()
  }

  let value: unknown
  try {
    value = JSON.parse(raw)
  } catch {
    return json({ error: 'Invalid JSON.' }, 400)
  }
  const result = boardCommand.safeParse(value)
  if (!result.success) {
    return json({ error: result.error.issues[0]?.message ?? 'Invalid request.' }, 400)
  }
  const mismatch = photoMismatch(result.data, files)
  if (mismatch) return json({ error: mismatch }, 400)
  return { command: result.data, files }
}

export async function listBoards() {
  return json(await directory(drizzle(env.DB)))
}

export async function newBoard(request: Request) {
  const input = await parseJson(request, createBoardInput)
  if (input instanceof Response) return input
  return json(await createBoard(drizzle(env.DB), input), 201)
}

export async function readBoard(boardId: string) {
  const snapshot = id.safeParse(boardId).success ? await loadBoard(drizzle(env.DB), boardId) : null
  return snapshot ? json(snapshot) : json({ error: 'Board not found.' }, 404)
}

export async function changeBoard(request: Request, boardId: string) {
  if (!id.safeParse(boardId).success) return json({ error: 'Board not found.' }, 404)
  const parsed = await parseCommand(request)
  if (parsed instanceof Response) return parsed
  const result = await env.BOARD_ROOMS.getByName(boardId).apply(
    boardId,
    parsed.command,
    parsed.files,
  )
  if ('error' in result) return json({ error: result.error }, result.status)
  return json(result.event)
}

/**
 * Serve a stored photo.
 *
 * Only bytes whose signature was checked at upload time are ever served, and
 * always with that detected type, so a crafted file cannot be reflected back as
 * HTML or SVG.
 */
export async function readPhoto(boardId: string, cardId: string, photoId: string) {
  if (
    !id.safeParse(boardId).success ||
    !id.safeParse(cardId).success ||
    !id.safeParse(photoId).success
  ) {
    return json({ error: 'Photo not found.' }, 404)
  }
  const row = await drizzle(env.DB)
    .select({ mime: photos.mime, data: photos.data })
    .from(photos)
    .innerJoin(cards, eq(cards.id, photos.cardId))
    .where(and(eq(photos.id, photoId), eq(photos.cardId, cardId), eq(cards.boardId, boardId)))
    .get()
  if (!row) return json({ error: 'Photo not found.' }, 404)
  // D1 hands blobs back as ArrayBuffer; the column type is `unknown`.
  const data = row.data as ArrayBuffer
  return new Response(data, {
    headers: {
      'Content-Type': row.mime,
      'Content-Length': String(data.byteLength),
      // The bytes for an id never change, so the browser may keep them.
      'Cache-Control': 'private, max-age=31536000, immutable',
      'X-Content-Type-Options': 'nosniff',
      'Content-Disposition': 'inline',
    },
  })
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
