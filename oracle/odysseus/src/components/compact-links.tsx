import './compact-links.css'
import { Decoration, DecorationSet } from '@tiptap/pm/view'
import type { EditorState } from '@tiptap/pm/state'
import type { ReactNode } from 'react'
import { compactLinks, type CompactLink } from '../domain/compact-links'

function attributes(link: CompactLink) {
  return {
    href: link.href,
    title: link.href,
    target: '_blank',
    rel: 'noopener noreferrer',
    className: 'compact-link',
    'data-site': link.site,
    'aria-label': link.label ? link.site + ' · ' + link.label : link.site,
  }
}

function caption(link: CompactLink) {
  return link.label || link.site
}

export function LinkedText({ text }: { text: string }) {
  const parts: ReactNode[] = []
  let from = 0
  for (const link of compactLinks(text)) {
    parts.push(
      text.slice(from, link.start),
      <a key={link.start} {...attributes(link)}>
        {caption(link)}
      </a>,
    )
    from = link.start + link.href.length
  }
  return (
    <>
      {parts}
      {text.slice(from)}
    </>
  )
}

// Decorations keep the original URL in the document, selection and clipboard.
// Moving the caret inside a link reveals the full text for editing.
export function linkDecorations({ doc, selection }: EditorState) {
  const decorations: Decoration[] = []
  doc.descendants((node, pos) => {
    if (!node.isText || !node.text || node.marks.some((mark) => mark.type.spec.code)) return
    for (const link of compactLinks(node.text)) {
      const from = pos + link.start
      const to = from + link.href.length
      if (selection.from < to && selection.to > from) continue
      decorations.push(
        Decoration.inline(from, to, { class: 'hidden' }),
        Decoration.widget(
          from,
          () => {
            const element = document.createElement('a')
            const { 'data-site': site, 'aria-label': label, ...attrs } = attributes(link)
            Object.assign(element, attrs)
            element.dataset.site = site
            element.setAttribute('aria-label', label)
            element.textContent = caption(link)
            return element
          },
          { key: link.href, side: -1, stopEvent: () => true },
        ),
      )
    }
  })
  return DecorationSet.create(doc, decorations)
}
