import { Node } from '@tiptap/core'
import { EditorContent, useEditor, useEditorState } from '@tiptap/react'
import { StarterKit } from '@tiptap/starter-kit'
import { useEffect } from 'react'
import { invalidDocument, plainText, type Document } from './document'
import type { Roster } from './card-fields'
import './rich-editor.css'

const mention = Node.create({
  name: 'mention',
  group: 'inline',
  inline: true,
  atom: true,
  addAttributes: () => ({ memberId: { default: null }, name: { default: '' } }),
  renderText: ({ node }) => '@' + node.attrs.name,
  renderHTML: ({ node }) => ['mark', {}, '@' + node.attrs.name],
})

const extensions = [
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
  mention,
]

const tools = [
  { label: 'Bold', mark: 'bold', action: 'toggleBold', glyph: <b>B</b> },
  { label: 'Italic', mark: 'italic', action: 'toggleItalic', glyph: <i>I</i> },
  { label: 'Strikethrough', mark: 'strike', action: 'toggleStrike', glyph: <s>S</s> },
  { label: 'Bulleted list', mark: 'bulletList', action: 'toggleBulletList', glyph: '• List' },
  { label: 'Numbered list', mark: 'orderedList', action: 'toggleOrderedList', glyph: '1. List' },
] as const

export function RichEditor({
  label,
  value,
  disabled,
  roster,
  onChange,
}: {
  label: string
  value: Document
  disabled: boolean
  roster: Roster
  onChange: (doc: Document) => void
}) {
  // Mount per draft. Remote revisions must not replace unsaved typing.
  const editor = useEditor({
    extensions,
    content: value,
    immediatelyRender: false,
    injectCSS: false,
    editable: !disabled,
    editorProps: {
      attributes: {
        role: 'textbox',
        'aria-label': label,
        'aria-multiline': 'true',
        class: 'rich-text',
      },
    },
    onUpdate: ({ editor }) => onChange(editor.getJSON() as Document),
  })
  useEffect(() => {
    editor?.setEditable(!disabled, false)
  }, [editor, disabled])
  const active = useEditorState({
    editor,
    selector: ({ editor }) => tools.map(({ mark }) => editor?.isActive(mark)),
  })
  const issue = invalidDocument(value)
  const length = plainText(value).length
  return (
    <div className="rich-field">
      <span>{label}</span>
      <div className="rich-editor">
        <div className="rich-tools" role="group" aria-label={label + ' formatting'}>
          {tools.map(({ label, mark, action, glyph }, i) => (
            <button
              type="button"
              className="quiet"
              disabled={!editor || disabled}
              key={mark}
              aria-label={label}
              title={label}
              aria-pressed={!!active?.[i]}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => editor?.chain().focus()[action]().run()}
            >
              {glyph}
            </button>
          ))}
          <select
            aria-label="Mention a teammate"
            disabled={disabled || !editor || !roster.data}
            value=""
            onChange={(event) => {
              const person = roster.data?.find((item) => item.id === event.currentTarget.value)
              if (person)
                editor
                  ?.chain()
                  .focus()
                  .insertContent([
                    { type: 'mention', attrs: { memberId: person.id, name: person.name } },
                    { type: 'text', text: ' ' },
                  ])
                  .run()
            }}
          >
            <option value="" disabled>
              @ Mention
            </option>
            {roster.data?.map((person) => (
              <option key={person.id} value={person.id}>
                {person.name}
              </option>
            ))}
          </select>
        </div>
        <EditorContent editor={editor} />
      </div>
      {issue ? <span role="alert">{issue}</span> : length > 7000 && <small>{length}/8000</small>}
    </div>
  )
}
