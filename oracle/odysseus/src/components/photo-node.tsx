import { Node } from '@tiptap/core'
import { type NodeViewProps, NodeViewWrapper, ReactNodeViewRenderer } from '@tiptap/react'
import type { RichDocument } from '../domain/rich-text'
import { Close } from './icons'
import { photoAlbum, PhotoPreview } from './photo-viewer'
import { Button } from './ui'

// Only the ID and alternative text travel with the document. The editor
// resolves each ID to either a local preview or a saved photo.
export const PhotoNode = Node.create<{ url: (id: string) => string }>({
  name: 'image',
  group: 'block',
  atom: true,
  draggable: false,
  addAttributes: () => ({ id: { default: null }, alt: { default: '' } }),
  renderHTML({ HTMLAttributes }) {
    return [
      'img',
      {
        'data-photo': '',
        src: this.options.url(String(HTMLAttributes.id)),
        alt: String(HTMLAttributes.alt ?? ''),
      },
    ]
  },
  addNodeView() {
    return ReactNodeViewRenderer(PhotoView)
  },
})

function PhotoView({ node, editor, extension, deleteNode, selected }: NodeViewProps) {
  return (
    <NodeViewWrapper contentEditable={false} className="group/photo relative w-fit max-w-full">
      <PhotoPreview
        id={node.attrs.id}
        selected={selected}
        alt={node.attrs.alt}
        src={extension.options.url(node.attrs.id)}
        album={() => photoAlbum(editor.getJSON() as RichDocument, extension.options.url)}
      />
      <Button
        variant="icon"
        aria-label="Remove photo"
        title="Remove photo"
        className="group/remove absolute -top-2 -right-2 size-8 rounded-full text-white transition-opacity enabled:hover:bg-transparent enabled:hover:text-white pointer-fine:opacity-0 pointer-fine:group-hover/photo:opacity-100 pointer-fine:group-focus-within/photo:opacity-100"
        onClick={deleteNode}
      >
        <span className="grid size-5 place-items-center rounded-full bg-ink/85 shadow-sm ring-[1.5px] ring-white group-hover/remove:bg-ink">
          <Close size={13} />
        </span>
      </Button>
    </NodeViewWrapper>
  )
}
