import { Fragment, type ReactNode } from 'react'

type Mark = { type: 'bold' | 'italic' | 'strike' }
export type RichNode =
  | { type: 'mention'; attrs: { memberId: string; name: string }; marks?: Mark[] }
  | { type: 'text'; text: string; marks?: Mark[] }
  | { type: 'hardBreak' }
  | {
      type: 'paragraph' | 'listItem' | 'bulletList' | 'orderedList'
      content?: RichNode[]
      attrs?: { start: number }
    }
export type Document = { type: 'doc'; content: RichNode[] }

export function fromText(value: string): Document {
  return {
    type: 'doc',
    content: value
      .split('\n')
      .map((text) => ({
        type: 'paragraph',
        ...(text ? { content: [{ type: 'text' as const, text }] } : {}),
      })),
  }
}

export function plainText(doc: Document) {
  function text(node: RichNode): string {
    switch (node.type) {
      case 'text':
        return node.text
      case 'mention':
        return '@' + node.attrs.name
      case 'hardBreak':
        return '\n'
      default:
        return node.content?.map(text).join(node.type === 'paragraph' ? '' : '\n') ?? ''
    }
  }
  return doc.content.map(text).join('\n')
}

export function invalidDocument(doc: Document) {
  if (plainText(doc).length > 8000) return 'Use up to 8,000 characters.'
  if (JSON.stringify(doc).length > 48000) return 'Reduce the amount of formatting.'
  function depth(node: RichNode): number {
    if (!('content' in node) || !node.content) return 0
    return (
      (node.type === 'orderedList' || node.type === 'bulletList' ? 1 : 0) +
      Math.max(0, ...node.content.map(depth))
    )
  }
  if (doc.content.some((n) => depth(n) > 4)) return 'Keep lists to four levels.'
}

function render(node: RichNode): ReactNode {
  switch (node.type) {
    case 'text':
    case 'mention': {
      let content: ReactNode = node.type === 'mention' ? <mark>@{node.attrs.name}</mark> : node.text
      for (const mark of node.marks ?? []) {
        if (mark.type === 'bold') content = <strong>{content}</strong>
        if (mark.type === 'italic') content = <em>{content}</em>
        if (mark.type === 'strike') content = <s>{content}</s>
      }
      return content
    }
    case 'hardBreak':
      return <br />
    case 'paragraph':
      return <p>{children(node.content)}</p>
    case 'listItem':
      return <li>{children(node.content)}</li>
    case 'orderedList':
      return <ol start={node.attrs?.start}>{children(node.content)}</ol>
    case 'bulletList':
      return <ul>{children(node.content)}</ul>
  }
}

function children(nodes?: RichNode[]) {
  return nodes?.map((node, i) => <Fragment key={i}>{render(node)}</Fragment>)
}

export function DocumentBody({ document }: { document: Document }) {
  return <div className="rich-text">{children(document.content)}</div>
}
