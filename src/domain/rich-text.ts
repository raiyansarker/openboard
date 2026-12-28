// The subset of ProseMirror JSON that OpenBoard accepts and renders.
export type Photo = { type: 'image'; attrs: { id: string; alt: string }; content?: never }
export type RichNode =
  | Photo
  | {
      type: 'paragraph' | 'text' | 'hardBreak' | 'orderedList' | 'bulletList' | 'listItem'
      text?: string
      marks?: { type: 'bold' | 'italic' | 'strike' }[]
      attrs?: { start: number; type?: null }
      content?: RichNode[]
    }
export type RichDocument = { type: 'doc'; content: RichNode[] }

export const maxPhotos = 6
export const maxPhotoBytes = 512 * 1024
export const photoTypes = ['image/jpeg', 'image/png', 'image/webp'] as const
export type PhotoUpload = { id: string; mime: (typeof photoTypes)[number]; data: ArrayBuffer }

export function photoPath(boardId: string, cardId: string, id: string) {
  return `/api/boards/${boardId}/cards/${cardId}/photos/${id}`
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
  if (node.type === 'text') return node.text ?? ''
  if (node.type === 'hardBreak') return '\n'
  return node.content?.map(nodeText).join(node.type === 'paragraph' ? '' : '\n') ?? ''
}

export function plainText(document: RichDocument) {
  return document.content.map(nodeText).join('\n')
}
