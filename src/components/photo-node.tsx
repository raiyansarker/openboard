import { Node } from '@tiptap/core'
import { type NodeViewProps, NodeViewWrapper, ReactNodeViewRenderer } from '@tiptap/react'
import { useState } from 'react'
import { createPortal } from 'react-dom'
import { twMerge } from 'tailwind-merge'
import { Close } from './icons'
import { Modal } from './primitives'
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

export function PhotoPreview({
  src,
  alt,
  id,
  selected,
}: {
  src: string
  alt: string
  id?: string
  selected?: boolean
}) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <button
        type="button"
        aria-label={alt ? `View photo, ${alt}` : 'View photo'}
        className="block w-full cursor-zoom-in rounded-lg"
        onClick={() => setOpen(true)}
      >
        <img
          data-photo={id}
          data-selected={selected}
          className={twMerge(
            'w-full rounded-lg bg-soft object-contain data-[selected=true]:ring-2 data-[selected=true]:ring-accent',
            id ? 'max-h-40' : 'max-h-60',
          )}
          loading={id ? 'eager' : 'lazy'}
          alt={alt}
          src={src}
        />
      </button>
      {/* Keep the viewer outside the editable node and its selection. */}
      {open &&
        createPortal(
          <Modal wide title="Photo preview" onDismiss={() => setOpen(false)}>
            <img className="size-full bg-charcoal object-contain select-none" alt={alt} src={src} />
          </Modal>,
          document.body,
        )}
    </>
  )
}

function PhotoView({ node, extension, deleteNode, selected }: NodeViewProps) {
  return (
    <NodeViewWrapper contentEditable={false} className="relative my-2">
      <PhotoPreview
        id={node.attrs.id}
        selected={selected}
        alt={node.attrs.alt}
        src={extension.options.url(node.attrs.id)}
      />
      <Button
        variant="icon"
        aria-label="Remove photo"
        title="Remove photo"
        className="absolute top-1 right-1 size-7 bg-white/90 shadow-sm enabled:hover:bg-white"
        onClick={deleteNode}
      >
        <Close size={14} />
      </Button>
    </NodeViewWrapper>
  )
}
