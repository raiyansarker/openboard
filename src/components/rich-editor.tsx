import { EditorContent, useEditor, useEditorState } from '@tiptap/react'
import StarterKit from '@tiptap/starter-kit'
import { Bold, Italic, List, ListOrdered, Strikethrough } from 'lucide-react'
import { Fragment, type ReactNode, useMemo } from 'react'
import { twMerge } from 'tailwind-merge'
import type { RichDocument, RichNode } from '../domain/rich-text'
import { photoNode } from './photo-node'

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
  { name: 'Bulleted list', mark: 'bulletList', action: 'toggleBulletList', icon: List },
  { name: 'Numbered list', mark: 'orderedList', action: 'toggleOrderedList', icon: ListOrdered },
] as const

const typography =
  'text-[13px]/5 wrap-anywhere [&_p]:min-h-5 [&_ul]:list-disc [&_ol]:list-decimal [&_ul]:pl-5 [&_ol]:pl-5 [&_strong]:font-bold'

type EditorProps = {
  initial: RichDocument
  onChange: (document: RichDocument) => void
  label: string
  placeholder: string
  compact?: boolean
  /** Turns a stored photo id into the URL that serves its bytes. */
  photoUrl?: (id: string) => string
}

export function RichEditor({
  initial,
  onChange,
  label,
  placeholder,
  compact,
  photoUrl,
}: EditorProps) {
  const empty =
    initial.content.length === 1 &&
    initial.content[0]?.type === 'paragraph' &&
    !initial.content[0].content?.length
  const extensions = useMemo(
    () => (photoUrl ? [...baseExtensions, photoNode(photoUrl)] : baseExtensions),
    [photoUrl],
  )
  const editor = useEditor({
    extensions,
    content: initial,
    immediatelyRender: false,
    injectCSS: false,
    editorProps: {
      handleKeyDown(view, event) {
        if (event.key !== 'Enter' || !(event.ctrlKey || event.metaKey) || event.isComposing)
          return false
        view.dom.closest('form')?.requestSubmit()
        return true
      },
      attributes: {
        role: 'textbox',
        'aria-multiline': 'true',
        'aria-label': label,
        class: twMerge(
          typography,
          'max-h-60 min-h-21 cursor-text overflow-y-auto overscroll-contain px-3 py-2.5 whitespace-pre-wrap outline-none focus-visible:outline-none',
          compact && 'min-h-16 max-h-40',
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
    <div className="overflow-hidden rounded-xl border border-line bg-white transition-shadow focus-within:border-accent/60 focus-within:ring-3 focus-within:ring-accent/10">
      <fieldset
        aria-label={`${label} formatting`}
        className="flex items-center gap-0.5 border-b border-line/70 px-1.5 py-1"
      >
        {formatting.map(({ name, mark, action, icon: Icon }, index) => (
          <button
            key={mark}
            type="button"
            title={name}
            aria-label={name}
            aria-pressed={selection?.active[index] ?? false}
            className="grid size-7 place-items-center rounded-md text-stone-600 hover:bg-soft aria-pressed:bg-violet-100 aria-pressed:text-accent"
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => editor?.chain().focus()[action]().run()}
          >
            <Icon size={15} strokeWidth={2} />
          </button>
        ))}
      </fieldset>
      <div className="relative">
        {empty && (
          <span className="pointer-events-none absolute top-2.5 left-3 text-[13px]/5 text-stone-400">
            {placeholder}
          </span>
        )}
        <EditorContent editor={editor} />
      </div>
    </div>
  )
}

function renderNode(node: RichNode, index: number): ReactNode {
  const content = node.content?.map(renderNode)
  switch (node.type) {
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

export function RichContent({ value }: { value: RichDocument }) {
  return (
    <div className={twMerge(typography, 'whitespace-pre-wrap')}>
      {value.content.map(renderNode)}
    </div>
  )
}
