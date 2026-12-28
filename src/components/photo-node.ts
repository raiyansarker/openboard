import { Node } from '@tiptap/core'

/**
 * A photo inside a rich document.
 *
 * The document stores only `{ id, alt }` — never a URL — so the bytes stay
 * behind the API and a board can be copied or re-hosted without rewriting every
 * description. The resolver turns an id into the route that serves it.
 */
export function photoNode(url: (id: string) => string) {
  return Node.create({
    name: 'image',
    group: 'block',
    atom: true,
    draggable: false,
    addAttributes: () => ({ id: { default: null }, alt: { default: '' } }),
    parseHTML: () => [{ tag: 'img[data-photo]' }],
    renderHTML({ HTMLAttributes }) {
      return [
        'img',
        {
          'data-photo': '',
          src: url(String(HTMLAttributes.id)),
          alt: String(HTMLAttributes.alt ?? ''),
        },
      ]
    },
    addNodeView() {
      return ({ node }) => {
        const img = document.createElement('img')
        img.src = url(String(node.attrs.id))
        img.alt = String(node.attrs.alt ?? '')
        img.loading = 'lazy'
        img.className = 'my-2 max-h-72 w-full rounded-xl object-cover'
        return { dom: img }
      }
    },
  })
}
