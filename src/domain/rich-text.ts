// The subset of ProseMirror JSON that OpenBoard accepts and renders.
export type RichNode = {
  type: 'paragraph' | 'text' | 'hardBreak' | 'orderedList' | 'bulletList' | 'listItem'
  text?: string
  marks?: { type: 'bold' | 'italic' | 'strike' }[]
  attrs?: { start: number; type?: null }
  content?: RichNode[]
}
export type RichDocument = { type: 'doc'; content: RichNode[] }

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
  if (node.type === 'text') return node.text ?? ''
  if (node.type === 'hardBreak') return '\n'
  return node.content?.map(nodeText).join(node.type === 'paragraph' ? '' : '\n') ?? ''
}

export function plainText(document: RichDocument) {
  return document.content.map(nodeText).join('\n')
}
