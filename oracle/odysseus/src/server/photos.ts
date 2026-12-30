import { env, waitUntil } from 'cloudflare:workers'
import { and, eq } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/d1'
import { boardCovers, boards, cards, photos } from '../db/schema'
import { id } from '../domain/commands'
import { type PhotoUpload, photoPath } from '../domain/rich-text'
import { signedIn } from './auth'
import { guestScope } from './guest-scope'
import { canAccessBoard } from './scope'
import { json } from './uploads'

const cacheName = 'openboard-photos'

function cacheKey(
  request: Request,
  boardId: string,
  cardId: string,
  photoId: string,
  revision: number,
) {
  // Ignore arbitrary query strings and never forward client headers or cookies.
  return new URL(`${photoPath(boardId, cardId, photoId)}/${revision}`, request.url).href
}

async function store(key: string, data: ArrayBuffer, mime: string) {
  try {
    const cache = await caches.open(cacheName)
    await cache.put(
      key,
      new Response(data, {
        headers: { 'Content-Type': mime, 'Cache-Control': 'public, max-age=86400' },
      }),
    )
  } catch {
    // A failed fill never changes the outcome of a committed upload or a read.
  }
}

export function cacheUploads(
  request: Request,
  boardId: string,
  cardId: string,
  revision: number,
  files: PhotoUpload[],
) {
  for (const file of files) {
    waitUntil(store(cacheKey(request, boardId, cardId, file.id, revision), file.data, file.mime))
  }
}

export async function readPhoto(
  request: Request,
  boardId: string,
  cardId: string,
  photoId: string,
) {
  if (!(await canAccessBoard(boardId))) return json({ error: 'Board not found.' }, 404)
  const missing = () => json({ error: 'Photo not found.' }, 404)
  if (![boardId, cardId, photoId].every((value) => id.safeParse(value).success)) return missing()

  // Deletions must work across all data centers. Check membership before
  // returning even a 304, without reading the blob on a cache hit.
  const db = drizzle(env.DB)
  const scope = and(eq(photos.id, photoId), eq(photos.cardId, cardId), eq(cards.boardId, boardId))
  const photo = await db
    .select({ mime: photos.mime, revision: photos.revision })
    .from(photos)
    .innerJoin(cards, eq(cards.id, photos.cardId))
    .where(scope)
    .get()
  if (!photo) return missing()

  const etag = `"${photoId}-${photo.revision}"`
  const headers = new Headers({
    'Cache-Control': 'private, no-cache',
    'Content-Type': photo.mime,
    'Content-Disposition': 'inline',
    'X-Content-Type-Options': 'nosniff',
    ETag: etag,
  })
  const tags = request.headers
    .get('If-None-Match')
    ?.split(',')
    .map((v) => v.trim().replace(/^W\//, ''))
  if (tags?.includes(etag) || tags?.includes('*'))
    return new Response(null, { status: 304, headers })

  const key = cacheKey(request, boardId, cardId, photoId, photo.revision)
  const hit = await caches
    .open(cacheName)
    .then((cache) => cache.match(key))
    .catch(() => undefined)
  if (hit?.ok) {
    headers.set('X-Photo-Cache', 'HIT')
    return new Response(hit.body, { headers })
  }

  const row = await db
    .select({ data: photos.data })
    .from(photos)
    .innerJoin(cards, eq(cards.id, photos.cardId))
    .where(and(scope, eq(photos.revision, photo.revision)))
    .get()
  if (!row) return missing()
  const data = row.data as ArrayBuffer
  waitUntil(store(key, data, photo.mime))
  headers.set('X-Photo-Cache', 'MISS')
  return new Response(data, { headers })
}

// One picture per board, addressed by the board id and busted by its timestamp.
// The bytes live apart from the board row, so a snapshot never carries them.
export async function readCover(request: Request, boardId: string) {
  if (!(await canAccessBoard(boardId))) return json({ error: 'Board not found.' }, 404)
  const missing = () => json({ error: 'Picture not found.' }, 404)
  if (!id.safeParse(boardId).success) return missing()
  const cover = await drizzle(env.DB)
    .select({ mime: boardCovers.mime, data: boardCovers.data, updatedAt: boardCovers.updatedAt })
    .from(boardCovers)
    .where(eq(boardCovers.boardId, boardId))
    .get()
  if (!cover) return missing()
  const etag = `"cover-${boardId}-${cover.updatedAt}"`
  const headers = new Headers({
    // Revalidate membership before serving cached board covers.
    'Cache-Control': 'private, no-cache',
    'Content-Type': cover.mime,
    'Content-Disposition': 'inline',
    'X-Content-Type-Options': 'nosniff',
    ETag: etag,
  })
  const tags = request.headers
    .get('If-None-Match')
    ?.split(',')
    .map((value) => value.trim().replace(/^W\//, ''))
  if (tags?.includes(etag) || tags?.includes('*'))
    return new Response(null, { status: 304, headers })
  return new Response(cover.data as ArrayBuffer, { headers })
}

export async function publicMedia(key: string, file: string, guestRequest?: Request) {
  const missing = () =>
    new Response(null, { status: 404, headers: { 'Cache-Control': 'no-store' } })
  if (!id.safeParse(key).success || (file !== 'cover' && !id.safeParse(file).success))
    return missing()
  const db = drizzle(env.DB)
  const visibility = guestRequest
    ? guestScope(key, (await signedIn(guestRequest, env))?.user)
    : eq(boards.publicId, key)
  const image =
    file === 'cover'
      ? await db
          .select({ data: boardCovers.data, mime: boardCovers.mime })
          .from(boards)
          .innerJoin(boardCovers, eq(boardCovers.boardId, boards.id))
          .where(visibility)
          .get()
      : await db
          .select({ data: photos.data, mime: photos.mime })
          .from(boards)
          .innerJoin(cards, eq(cards.boardId, boards.id))
          .innerJoin(photos, eq(photos.cardId, cards.id))
          .where(and(visibility, eq(photos.id, file)))
          .get()
  if (!image) return missing()
  return new Response(image.data as ArrayBuffer, {
    headers: {
      'Cache-Control': 'no-store',
      'Content-Type': image.mime,
      'X-Content-Type-Options': 'nosniff',
      'Cross-Origin-Resource-Policy': 'same-origin',
    },
  })
}
