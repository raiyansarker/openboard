import { Mark, Node as TiptapNode, type Editor } from '@tiptap/core'
import {
  EditorContent,
  type NodeViewProps,
  NodeViewWrapper,
  ReactNodeViewRenderer,
  useEditor,
  useEditorState,
} from '@tiptap/react'
import { StarterKit } from '@tiptap/starter-kit'
import { Fragment, type ReactNode, useLayoutEffect, useMemo, useState } from 'react'
import { twMerge } from 'tailwind-merge'
import { useWorkspace } from '../client/workspace'
import { mentionQuery } from '../domain/chat-mentions'
import { MentionTag, useMentionPicker } from './mentions'
import type { usePhotos } from '../client/use-photos'
import { type Photo, photoTypes, type RichDocument, type RichNode } from '../domain/rich-text'
import {
  AtSign,
  Bold,
  Code,
  Underline,
  Highlighter,
  ClearFormatting,
  ImagePlus,
  Italic,
  ListBullet,
  ListOrdered,
  Strikethrough,
} from './icons'
import { linkDecorations, LinkedText } from './compact-links'
import { PhotoNode } from './photo-node'
import { photoAlbum, PhotoPreview } from './photo-viewer'

const MentionNode = TiptapNode.create<{ viewerId: string }>({
  name: 'mention',
  group: 'inline',
  inline: true,
  atom: true,
  addAttributes: () => ({ memberId: { default: null }, name: { default: '' } }),
  renderText: ({ node }) => '@' + node.attrs.name,
  renderHTML({ node }) {
    const mine = node.attrs.memberId === this.options.viewerId
    return [
      'mark',
      {
        class: 'mention-tag',
        'data-mention': node.attrs.memberId,
        ...(mine && { 'data-mine': 'true', title: 'Mentioned you' }),
      },
      '@' + node.attrs.name,
    ]
  },
  // The editor shows the same tag as the read-only view, so a mention keeps its
  // preview while the card is being written.
  addNodeView() {
    return ReactNodeViewRenderer(MentionView)
  },
})

function MentionView({ node, extension }: NodeViewProps) {
  return (
    <NodeViewWrapper as="span" contentEditable={false}>
      <MentionTag
        memberId={node.attrs.memberId}
        name={node.attrs.name}
        mine={node.attrs.memberId === extension.options.viewerId}
      />
    </NodeViewWrapper>
  )
}

function tokenAtCursor(editor: Editor | null) {
  if (!editor) return
  const { empty, $from } = editor.state.selection
  if (!empty || !$from.parent.isTextblock) return
  const prefix = $from.parent.textBetween(0, $from.parentOffset, '\n', '\n')
  const token = mentionQuery(prefix, prefix.length, [])
  if (token) return { query: token.query, from: $from.start() + token.start, to: $from.pos }
}

const Highlight = Mark.create({
  name: 'highlight',
  parseHTML: () => [{ tag: 'mark:not([data-mention])' }],
  renderHTML: () => ['mark', { class: 'text-highlight' }, 0],
  addKeyboardShortcuts() {
    return { 'Mod-Shift-h': () => this.editor.commands.toggleMark(this.name) }
  },
})

const baseExtensions = [
  Highlight,
  StarterKit.configure({
    heading: false,
    blockquote: false,
    codeBlock: false,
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
  { name: 'Underline', mark: 'underline', action: 'toggleUnderline', icon: Underline },
  { name: 'Strikethrough', mark: 'strike', action: 'toggleStrike', icon: Strikethrough },
  { name: 'Highlight', mark: 'highlight', action: 'toggleMark', icon: Highlighter },
  { name: 'Inline code', mark: 'code', action: 'toggleCode', icon: Code },
  { name: 'Bulleted list', mark: 'bulletList', action: 'toggleBulletList', icon: ListBullet },
  { name: 'Numbered list', mark: 'orderedList', action: 'toggleOrderedList', icon: ListOrdered },
] as const

const typography =
  'rich-text text-sm/5.5 wrap-anywhere [&_p]:min-h-5 [&_ul]:list-disc [&_ol]:list-decimal [&_ul]:pl-5 [&_ol]:pl-5 [&_strong]:font-bold'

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
  const { viewer } = useWorkspace()
  const [suggest, setSuggest] = useState(false)
  const [dragging, setDragging] = useState(false)
  const empty =
    initial.content.length === 1 &&
    initial.content[0]?.type === 'paragraph' &&
    !initial.content[0].content?.length
  const extensions = useMemo(
    () => [
      ...baseExtensions,
      PhotoNode.configure({ url: photos.url }),
      MentionNode.configure({ viewerId: viewer.id }),
    ],
    [photos.url, viewer.id],
  )
  const editor = useEditor({
    extensions,
    content: initial,
    immediatelyRender: false,
    autofocus: focusOnMount ? 'end' : false,
    injectCSS: false,
    editorProps: {
      decorations: linkDecorations,
      attributes: {
        role: 'textbox',
        'aria-multiline': 'true',
        'aria-label': label,
        class: twMerge(
          typography,
          'cursor-text overflow-y-auto overscroll-contain px-3 py-2.5 whitespace-pre-wrap outline-none focus-visible:outline-none [scrollbar-width:thin]',
          actions
            ? 'min-h-15 max-h-[clamp(6rem,21dvh,11rem)] [--photo-height:5rem]'
            : 'min-h-24 max-h-[clamp(10rem,42dvh,21rem)] bg-white',
        ),
      },
    },
    onBlur: () => setSuggest(false),
    onSelectionUpdate: () => setSuggest(false),
    onUpdate: ({ editor }) => {
      setSuggest(true)
      onChange(editor.getJSON() as RichDocument)
    },
  })
  const selection = useEditorState({
    editor,
    selector: ({ editor }) => ({
      token: tokenAtCursor(editor),
      active: formatting.map((tool) => editor?.isActive(tool.mark) ?? false),
    }),
  })
  const token = suggest ? selection?.token : undefined
  const picker = useMentionPicker({
    query: token?.query,
    dismiss: () => setSuggest(false),
    anchor: () => (editor && token ? editor.view.coordsAtPos(token.from) : undefined),
    select(person) {
      if (!token || !editor) return
      const { from, to } = token
      const next = editor.state.doc.textBetween(to, Math.min(to + 1, editor.state.doc.content.size))
      editor
        .chain()
        .focus()
        .insertContentAt({ from, to }, [
          { type: 'mention', attrs: { memberId: person.id, name: person.name } },
          ...(/^\s/.test(next) ? [] : [{ type: 'text', text: ' ' }]),
        ])
        .run()
      setSuggest(false)
    },
  })
  useLayoutEffect(() => {
    if (!editor) return
    const el = editor.view.dom
    if (picker.listId) el.setAttribute('aria-controls', picker.listId)
    else el.removeAttribute('aria-controls')
    if (picker.activeId) el.setAttribute('aria-activedescendant', picker.activeId)
    else el.removeAttribute('aria-activedescendant')
  }, [editor, picker.listId, picker.activeId])

  return (
    <div
      className={twMerge(
        'flex flex-col overflow-hidden rounded-xl border border-line transition-shadow focus-within:border-accent/60 focus-within:ring-3 focus-within:ring-accent/10',
        'bg-white shadow-xs',
      )}
    >
      <div className="relative">
        {empty && (
          <span className="pointer-events-none absolute top-2.5 left-3 text-sm/5.5 text-muted">
            {placeholder}
          </span>
        )}
        {picker.menu}
        <EditorContent
          onKeyDownCapture={picker.keyDown}
          editor={editor}
          onPasteCapture={(event) => {
            if (!editor || !event.clipboardData.files.length) return
            event.preventDefault()
            event.stopPropagation()
            void photos.insert(editor, Array.from(event.clipboardData.files))
          }}
          onDragOverCapture={(event) => {
            if (!event.dataTransfer.types.includes('Files')) return
            event.preventDefault()
            setDragging(true)
          }}
          onDragLeave={(event) => {
            if (
              event.relatedTarget instanceof Node &&
              event.currentTarget.contains(event.relatedTarget)
            )
              return
            setDragging(false)
          }}
          onDropCapture={(event) => {
            setDragging(false)
            if (!editor || !event.dataTransfer.files.length) return
            event.preventDefault()
            event.stopPropagation()
            const drop = editor.view.posAtCoords({ left: event.clientX, top: event.clientY })
            if (drop) editor.commands.setTextSelection(drop.pos)
            void photos.insert(editor, Array.from(event.dataTransfer.files))
          }}
        />
        {dragging && (
          <div className="pointer-events-none absolute inset-1 flex items-center justify-center gap-2 rounded-lg border border-dashed border-accent bg-violet-50/90 text-[13px] font-semibold text-accent">
            <ImagePlus size={17} /> Drop photos here
          </div>
        )}
      </div>
      <div
        className={twMerge(
          'flex flex-wrap items-center gap-0.5 border-t border-line/60 p-1.5',
          actions ? 'bg-white' : 'bg-soft/60',
        )}
      >
        <fieldset
          aria-label={`${label} formatting`}
          className="flex min-w-0 flex-wrap items-center gap-0.5"
        >
          {formatting.map(({ name, mark, action, icon: Icon }, index) => (
            <button
              key={mark}
              type="button"
              title={name}
              aria-label={name}
              aria-pressed={selection?.active[index] ?? false}
              className="grid size-7 place-items-center rounded-md text-muted hover:bg-ink/5 hover:text-ink aria-pressed:bg-violet-100 aria-pressed:text-accent"
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => {
                if (!editor) return
                const chain = editor.chain().focus()
                if (action === 'toggleMark') chain.toggleMark(mark).run()
                else chain[action]().run()
              }}
            >
              <Icon size={15} />
            </button>
          ))}
          <button
            type="button"
            title="Clear text formatting"
            aria-label="Clear text formatting"
            className="grid size-7 place-items-center rounded-md text-muted hover:bg-ink/5 hover:text-ink"
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => {
              if (!editor) return
              const chain = editor.chain().focus()
              if (editor.state.selection.empty) {
                chain
                  .command(({ tr }) => {
                    tr.setStoredMarks([])
                    return true
                  })
                  .run()
              } else chain.unsetAllMarks().run()
            }}
          >
            <ClearFormatting size={15} />
          </button>
        </fieldset>
        <button
          type="button"
          title="Mention a member"
          aria-label={`Mention a member in ${label.toLowerCase()}`}
          className="grid size-7 place-items-center rounded-md text-muted hover:bg-ink/5 hover:text-ink"
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => {
            if (!editor) return
            const { $from } = editor.state.selection
            const before = $from.parent.textBetween(0, $from.parentOffset, '\n', '\n')
            editor
              .chain()
              .focus()
              .insertContent(before && !/\s$/.test(before) ? ' @' : '@')
              .run()
          }}
        >
          <AtSign size={15} />
        </button>
        <label
          className="relative ml-1 min-h-7 cursor-pointer flex-row items-center justify-center gap-1.5 rounded-md px-1.5 text-xs font-medium text-muted hover:bg-ink/5 hover:text-ink has-focus-visible:ring-2 has-focus-visible:ring-accent has-disabled:cursor-wait"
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

function renderNode(
  node: RichNode,
  index: number,
  photo: (image: Photo) => ReactNode,
  viewerId?: string,
): ReactNode {
  const content = node.content?.map((child, i) => renderNode(child, i, photo, viewerId))
  switch (node.type) {
    case 'image':
      return (
        <div key={index} className="node-image">
          {photo(node)}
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
    case 'mention':
    case 'text': {
      let text: ReactNode =
        node.type === 'mention' ? (
          <MentionTag
            memberId={node.attrs.memberId}
            name={node.attrs.name}
            mine={node.attrs.memberId === viewerId}
          />
        ) : node.marks?.some((mark) => mark.type === 'code') ? (
          node.text
        ) : (
          <LinkedText text={node.text ?? ''} />
        )
      for (const mark of node.marks ?? []) {
        if (mark.type === 'bold') text = <strong>{text}</strong>
        if (mark.type === 'italic') text = <em>{text}</em>
        if (mark.type === 'underline') text = <u>{text}</u>
        if (mark.type === 'highlight') text = <mark className="text-highlight">{text}</mark>
        if (mark.type === 'code') text = <code>{text}</code>
        if (mark.type === 'strike') text = <s>{text}</s>
      }
      return <Fragment key={index}>{text}</Fragment>
    }
  }
}

export function RichContent({
  value,
  viewerId,
  photoUrl,
}: {
  value: RichDocument
  viewerId?: string
  photoUrl: (id: string) => string
}) {
  const photo = ({ attrs }: Photo) => (
    <PhotoPreview
      alt={attrs.alt}
      src={photoUrl(attrs.id)}
      album={() => photoAlbum(value, photoUrl)}
    />
  )
  return (
    <div className={twMerge(typography, 'whitespace-pre-wrap')}>
      {value.content.map((node, i) => renderNode(node, i, photo, viewerId))}
    </div>
  )
}
