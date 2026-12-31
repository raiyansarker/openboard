import { apiUrl } from '../client/http'

// The subset of ProseMirror JSON that Open Board accepts and renders.
export const textMarks = ['bold', 'italic', 'strike', 'underline', 'code', 'highlight'] as const
type TextMark = { type: (typeof textMarks)[number] }
export type Photo = { type: 'image'; attrs: { id: string; alt: string }; content?: never }
export type Mention = {
  type: 'mention'
  attrs: { memberId: string; name: string }
  marks?: TextMark[]
  content?: never
}
export type RichNode =
  | Mention
  | Photo
  | {
      type: 'paragraph' | 'text' | 'hardBreak' | 'orderedList' | 'bulletList' | 'listItem'
      text?: string
      marks?: TextMark[]
      attrs?: { start: number; type?: null }
      content?: RichNode[]
    }
export type RichDocument = { type: 'doc'; content: RichNode[] }

export const maxPhotos = 6
export const maxPhotoBytes = 512 * 1024
export const photoTypes = ['image/jpeg', 'image/png', 'image/webp'] as const
export type PhotoUpload = { id: string; mime: (typeof photoTypes)[number]; data: ArrayBuffer }

// A photo is addressed on the API origin. The dev server serves only the app,
// so a relative path would ask it for the bytes and answer 404; a deployment
// that serves the app from Agamemnon has one origin and this stays the same.
export function photoPath(boardId: string, cardId: string, id: string) {
  return apiUrl(`/api/boards/${boardId}/cards/${cardId}/photos/${id}`)
}

export function photosIn(document?: RichDocument | null): Photo[] {
  const photos: Photo[] = []
  function visit(node: RichNode) {
    if (node.type === 'image') photos.push(node)
    else node.content?.forEach(visit)
  }
  document?.content.forEach(visit)
  return photos
}

export function hasContent(document: RichDocument) {
  return !!plainText(document).trim() || photosIn(document).length > 0
}

export function fromPlainText(text: string): RichDocument {
  return {
    type: 'doc',
    content: text.split('\n').map((line) => ({
      type: 'paragraph',
      ...(line && { content: [{ type: 'text' as const, text: line }] }),
    })),
  }
}

function nodeText(node: RichNode): string {
  if (node.type === 'image') return ''
  if (node.type === 'mention') return '@' + node.attrs.name
  if (node.type === 'text') return node.text ?? ''
  if (node.type === 'hardBreak') return '\n'
  return node.content?.map(nodeText).join(node.type === 'paragraph' ? '' : '\n') ?? ''
}

export function plainText(document: RichDocument) {
  return document.content.map(nodeText).join('\n')
}

export function mentionIds(doc: RichDocument) {
  const ids = new Set<string>()
  function visit(node: RichNode) {
    if (node.type === 'mention') ids.add(node.attrs.memberId)
    else node.content?.forEach(visit)
  }
  doc.content.forEach(visit)
  return [...ids]
}

// Public projections and stale selections keep the visible name, without
// exposing a membership ID or attributing a mention to the wrong person.
export function resolveDocumentMentions(
  doc: RichDocument,
  names?: Map<string, string>,
): RichDocument {
  function resolve(node: RichNode): RichNode {
    if (node.type === 'mention') {
      if (names?.get(node.attrs.memberId) === node.attrs.name) return node
      return { type: 'text', text: '@' + node.attrs.name, ...(node.marks && { marks: node.marks }) }
    }
    return node.content ? { ...node, content: node.content.map(resolve) } : node
  }
  return { type: 'doc', content: doc.content.map(resolve) }
}
