import { env } from 'cloudflare:workers'
import { drizzle } from 'drizzle-orm/d1'
import type { ZodType } from 'zod'
import { createBoard, directory, loadBoard, loadComments } from '../db/boards'
import { boardCommand, type Command, createBoardInput, id } from '../domain/commands'
import { can } from '../domain/permissions'
import { type PhotoUpload, photosIn, type RichDocument } from '../domain/rich-text'
import { cacheUploads } from './photos'
import { canAccessBoard, currentWorkspace } from './scope'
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

export async function parseJson<T>(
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
 * Every upload belongs to either a document or the picture on a board or card.
 */
function photoMismatch(command: Command, files: PhotoUpload[]) {
  if (!files.length) return null
  // A board picture is a single blob with no document behind it.
  if (command.type === 'board.cover') {
    return files.length === 1 ? null : 'Choose one picture for the board.'
  }
  // A photo on a new card becomes its cover; the card does not exist yet.
  if (command.type === 'card.create') {
    return files.length === 1 ? null : 'Choose one photo for the card.'
  }
  const referenced = new Set(photosIn(documentOf(command)).map((photo) => photo.attrs.id))
  if (command.type === 'card.update' && command.fields.photoCover)
    referenced.add(command.fields.photoCover)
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

// The active team lives on the session and can change in another tab. This
// optional precondition never lets a caller choose the scope of a request.
async function directoryScope(request: Request) {
  const workspace = await currentWorkspace()
  const expected = request.headers.get('X-OpenBoard-Organization')
  return expected !== null && expected !== workspace.organizationId
    ? json({ error: 'Your active organization changed. Reload this page before continuing.' }, 409)
    : workspace
}

export async function listBoards(request: Request) {
  const scope = await directoryScope(request)
  return scope instanceof Response
    ? scope
    : json(await directory(drizzle(env.DB), scope.organizationId))
}

export async function newBoard(request: Request) {
  const input = await parseJson(request, createBoardInput)
  if (input instanceof Response) return input
  const scope = await directoryScope(request)
  if (scope instanceof Response) return scope
  if (!can(scope.role, 'board.create')) return json({ error: 'Cannot create boards.' }, 403)
  return json(await createBoard(drizzle(env.DB), input, scope.organizationId), 201)
}

export async function readBoard(boardId: string) {
  const snapshot = id.safeParse(boardId).success
    ? await loadBoard(drizzle(env.DB), boardId, (await currentWorkspace()).organizationId)
    : null
  return snapshot ? json(snapshot) : json({ error: 'Board not found.' }, 404)
}

export async function changeBoard(request: Request, boardId: string) {
  if (!id.safeParse(boardId).success || !(await canAccessBoard(boardId)))
    return json({ error: 'Board not found.' }, 404)
  const parsed = await parseCommand(request)
  if (parsed instanceof Response) return parsed
  const result = await env.BOARD_ROOMS.getByName(boardId).apply(
    boardId,
    (await currentWorkspace()).sessionId,
    parsed.command,
    parsed.files,
  )
  if ('error' in result) return json({ error: result.error }, result.status)
  const { change, board } = result.event
  if (change.kind === 'card.put' && parsed.files.length) {
    cacheUploads(request, boardId, change.card.id, board.revision, parsed.files)
  }
  return json(result.event)
}

export async function connect(request: Request, boardId: string) {
  if (!id.safeParse(boardId).success || !(await canAccessBoard(boardId)))
    return json({ error: 'Board not found.' }, 404)
  if (!sameOrigin(request)) return json({ error: 'Unexpected origin.' }, 403)
  if (request.headers.get('Upgrade')?.toLowerCase() !== 'websocket') {
    return json({ error: 'Expected a WebSocket upgrade.' }, 426)
  }
  const url = new URL(request.url)
  url.searchParams.set('board', boardId)
  const upgrade = new Request(url, request)
  upgrade.headers.set('x-openboard-session', (await currentWorkspace()).sessionId)
  return env.BOARD_ROOMS.getByName(boardId).fetch(upgrade)
}

export async function readComments(request: Request, boardId: string, cardId: string) {
  if (!(await canAccessBoard(boardId))) return json({ error: 'Board not found.' }, 404)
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
