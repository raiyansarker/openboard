import { id } from '../domain/commands'
import { maxPhotoBytes, maxPhotos, type PhotoUpload } from '../domain/rich-text'

export const jsonLimit = 128 * 1024
// Leave room for multipart boundaries and the JSON command as well as the files.
// A card edit may upload a cover alongside a full six-photo description.
const maxFiles = maxPhotos + 1
export const uploadLimit = jsonLimit + maxFiles * maxPhotoBytes + 16 * 1024

export function json(value: unknown, status = 200) {
  return Response.json(value, { status, headers: { 'Cache-Control': 'no-store' } })
}

export async function readBody(request: Request, limit: number) {
  if (Number(request.headers.get('content-length')) > limit) {
    return json({ error: 'Request too large.' }, 413)
  }
  const reader = request.body?.getReader()
  if (!reader) return json({ error: 'Expected a request body.' }, 400)
  const chunks: BlobPart[] = []
  let bytes = 0
  while (true) {
    const { value, done } = await reader.read()
    if (done) break
    bytes += value.byteLength
    if (bytes > limit) {
      await reader.cancel()
      return json({ error: 'Request too large.' }, 413)
    }
    chunks.push(value)
  }
  return new Blob(chunks, { type: request.headers.get('content-type') ?? '' })
}

// Require a recognized binary signature as well as the declared MIME type.
// Never serve user-provided HTML, SVG or an arbitrary content type.
function imageType(data: ArrayBuffer): PhotoUpload['mime'] | undefined {
  const bytes = new Uint8Array(data)
  if (bytes.length < 24) return
  if (
    bytes[0] === 0xff &&
    bytes[1] === 0xd8 &&
    bytes[2] === 0xff &&
    bytes.at(-2) === 0xff &&
    bytes.at(-1) === 0xd9
  )
    return 'image/jpeg'
  if (
    [0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10].every((byte, index) => bytes[index] === byte) &&
    String.fromCharCode(...bytes.subarray(12, 16)) === 'IHDR'
  )
    return 'image/png'
  if (
    String.fromCharCode(...bytes.subarray(0, 4)) === 'RIFF' &&
    String.fromCharCode(...bytes.subarray(8, 15)) === 'WEBPVP8'
  )
    return 'image/webp'
}

export async function parseUploads(body: Blob, contentType?: string | null) {
  // Blob.type lowercases its input, including case-sensitive multipart boundaries.
  // So the caller passes the original Content-Type and it is put back on the
  // Response, whose headers formData() actually reads.
  const response = contentType
    ? new Response(body, { headers: { 'Content-Type': contentType } })
    : new Response(body)
  const form = await response.formData().catch(() => null)
  if (!form) return json({ error: 'Invalid photo upload.' }, 400)
  const commands = form.getAll('command')
  if (commands.length !== 1 || typeof commands[0] !== 'string') {
    return json({ error: 'Expected one JSON command.' }, 400)
  }
  if (new TextEncoder().encode(commands[0]).byteLength > jsonLimit) {
    return json({ error: 'Request too large.' }, 413)
  }
  const files: PhotoUpload[] = []
  for (const [key, file] of form) {
    if (key === 'command') continue
    if (
      typeof file === 'string' ||
      !id.safeParse(key).success ||
      files.length >= maxFiles ||
      files.some((upload) => upload.id === key)
    )
      return json({ error: 'Invalid photo upload.' }, 400)
    if (file.size > maxPhotoBytes) return json({ error: 'Photo is too large.' }, 413)
    const data = await file.arrayBuffer()
    const mime = imageType(data)
    if (!mime || mime !== file.type)
      return json({ error: 'Choose a JPEG, PNG or WebP photo.' }, 415)
    files.push({ id: key, mime, data })
  }
  if (!files.length) return json({ error: 'Choose a photo.' }, 400)
  return { body: commands[0], files }
}
