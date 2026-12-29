import { EditorContent, useEditor, useEditorState } from '@tiptap/react'
import StarterKit from '@tiptap/starter-kit'
import { Fragment, type ReactNode, useMemo } from 'react'
import { twMerge } from 'tailwind-merge'
import type { usePhotos } from '../client/use-photos'
import { photoTypes, type RichDocument, type RichNode } from '../domain/rich-text'
import { Bold, ImagePlus, Italic, ListBullet, ListOrdered, Strikethrough } from './icons'
import { PhotoNode, PhotoPreview } from './photo-node'

const baseExtensions = [
  StarterKit.configure({
    heading: false,
    blockquote: false,
    codeBlock: false,
    code: false,
    underline: false,
    link: false,
    horizontalRule: false,
    trailingNode: false,
    dropcursor: false,
    gapcursor: false,
  }),
]

const formatting = [
  { name: 'Bold', mark: 'bold', action: 'toggleBold', icon: Bold },
  { name: 'Italic', mark: 'italic', action: 'toggleItalic', icon: Italic },
  { name: 'Strikethrough', mark: 'strike', action: 'toggleStrike', icon: Strikethrough },
  { name: 'Bulleted list', mark: 'bulletList', action: 'toggleBulletList', icon: ListBullet },
  { name: 'Numbered list', mark: 'orderedList', action: 'toggleOrderedList', icon: ListOrdered },
] as const

const typography =
  'text-sm/5.5 wrap-anywhere [&_p]:min-h-5 [&_ul]:list-disc [&_ol]:list-decimal [&_ul]:pl-5 [&_ol]:pl-5 [&_strong]:font-bold'

type EditorProps = {
  initial: RichDocument
  onChange: (document: RichDocument) => void
  label: string
  placeholder: string
  actions?: ReactNode
  focusOnMount?: boolean
  photos: ReturnType<typeof usePhotos>
}

export function RichEditor({
  initial,
  onChange,
  label,
  placeholder,
  actions,
  focusOnMount,
  photos,
}: EditorProps) {
  const empty =
    initial.content.length === 1 &&
    initial.content[0]?.type === 'paragraph' &&
    !initial.content[0].content?.length
  const extensions = useMemo(
    () => [...baseExtensions, PhotoNode.configure({ url: photos.url })],
    [photos.url],
  )
  const editor = useEditor({
    extensions,
    content: initial,
    immediatelyRender: false,
    autofocus: focusOnMount ? 'end' : false,
    injectCSS: false,
    editorProps: {
      attributes: {
        role: 'textbox',
        'aria-multiline': 'true',
        'aria-label': label,
        class: twMerge(
          typography,
          'max-h-60 min-h-21 cursor-text overflow-y-auto overscroll-contain px-3 py-2.5 whitespace-pre-wrap outline-none focus-visible:outline-none',
          // The description sits on the same off-white paper as the board, so a
          // long note reads as a page rather than as another input.
          actions ? 'min-h-15 max-h-[min(9rem,20dvh)] [&_img]:max-h-22' : 'min-h-24 bg-[#faf9f6]',
        ),
      },
    },
    onUpdate: ({ editor }) => onChange(editor.getJSON() as RichDocument),
  })
  const selection = useEditorState({
    editor,
    selector: ({ editor }) => ({
      active: formatting.map((tool) => editor?.isActive(tool.mark) ?? false),
    }),
  })
  return (
    <div
      className={twMerge(
        'flex flex-col overflow-hidden rounded-xl border border-line transition-shadow focus-within:border-accent/60 focus-within:ring-3 focus-within:ring-accent/10',
        actions ? 'bg-white' : 'bg-[#faf9f6]',
      )}
    >
      <div className="relative">
        {empty && (
          <span className="pointer-events-none absolute top-2.5 left-3 text-sm/5.5 text-muted/85">
            {placeholder}
          </span>
        )}
        <EditorContent
          editor={editor}
          onPasteCapture={(event) => {
            if (!editor || !event.clipboardData.files.length) return
            event.preventDefault()
            event.stopPropagation()
            void photos.insert(editor, Array.from(event.clipboardData.files))
          }}
          onDragOver={(event) => {
            if (event.dataTransfer.types.includes('Files')) event.preventDefault()
          }}
          onDropCapture={(event) => {
            if (!editor || !event.dataTransfer.files.length) return
            event.preventDefault()
            event.stopPropagation()
            const drop = editor.view.posAtCoords({ left: event.clientX, top: event.clientY })
            if (drop) editor.commands.setTextSelection(drop.pos)
            void photos.insert(editor, Array.from(event.dataTransfer.files))
          }}
        />
      </div>
      <div
        className={twMerge(
          'flex flex-wrap items-center gap-0.5 border-t border-line/60 p-1.5',
          actions ? 'bg-white' : 'bg-[#faf9f6]',
        )}
      >
        <fieldset aria-label={`${label} formatting`} className="flex items-center gap-0.5">
          {formatting.map(({ name, mark, action, icon: Icon }, index) => (
            <button
              key={mark}
              type="button"
              title={name}
              aria-label={name}
              aria-pressed={selection?.active[index] ?? false}
              className="grid size-7 place-items-center rounded-md text-muted hover:bg-ink/5 hover:text-ink aria-pressed:bg-violet-100 aria-pressed:text-accent"
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => editor?.chain().focus()[action]().run()}
            >
              <Icon size={15} />
            </button>
          ))}
        </fieldset>
        <label
          className="h-7 cursor-pointer flex-row items-center gap-1 rounded-md px-1.5 text-xs font-medium text-muted hover:bg-ink/5 focus-within:ring-2 focus-within:ring-accent"
          title={actions ? 'Add comment photo' : 'Add photo'}
        >
          <ImagePlus size={15} />
          {!actions && <span className="hidden sm:inline">Add photo</span>}
          <input
            type="file"
            aria-label={actions ? 'Add comment photo' : 'Add photo'}
            accept={photoTypes.join(',')}
            multiple
            disabled={!editor || photos.preparing}
            className="sr-only"
            onChange={(event) => {
              if (editor) void photos.insert(editor, Array.from(event.target.files ?? []))
              event.target.value = ''
            }}
          />
        </label>
        {actions}
      </div>
      {photos.preparing && (
        <p role="status" className="px-3 pb-2 text-xs text-muted">
          Preparing photos…
        </p>
      )}
      {photos.error && (
        <p role="alert" className="px-3 pb-2 text-xs text-danger">
          {photos.error}
        </p>
      )}
    </div>
  )
}

function renderNode(node: RichNode, index: number, photoUrl: (id: string) => string): ReactNode {
  const content = node.content?.map((child, i) => renderNode(child, i, photoUrl))
  switch (node.type) {
    case 'image':
      return (
        <div key={index} className="my-1">
          <PhotoPreview alt={node.attrs.alt} src={photoUrl(node.attrs.id)} />
        </div>
      )
    case 'paragraph':
      return <p key={index}>{content}</p>
    case 'hardBreak':
      return <br key={index} />
    case 'bulletList':
      return <ul key={index}>{content}</ul>
    case 'orderedList':
      return (
        <ol key={index} start={node.attrs?.start}>
          {content}
        </ol>
      )
    case 'listItem':
      return <li key={index}>{content}</li>
    case 'text': {
      let text: ReactNode = node.text
      for (const mark of node.marks ?? []) {
        if (mark.type === 'bold') text = <strong>{text}</strong>
        if (mark.type === 'italic') text = <em>{text}</em>
        if (mark.type === 'strike') text = <s>{text}</s>
      }
      return <Fragment key={index}>{text}</Fragment>
    }
  }
}

export function RichContent({
  value,
  photoUrl,
}: {
  value: RichDocument
  photoUrl: (id: string) => string
}) {
  return (
    <div className={twMerge(typography, 'whitespace-pre-wrap')}>
      {value.content.map((node, i) => renderNode(node, i, photoUrl))}
    </div>
  )
}
