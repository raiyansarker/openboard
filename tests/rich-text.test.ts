import { describe, expect, it } from 'vitest'
import { boardCommand } from '../src/domain/commands'
import { fromPlainText, plainText, type RichDocument, type RichNode } from '../src/domain/rich-text'
import { documentInput } from '../src/domain/validate-document'

describe('rich text', () => {
  it('keeps legacy descriptions searchable, even with empty paragraphs', () => {
    const text = 'A full line\n\nA second paragraph\n'
    const doc = documentInput.parse(fromPlainText(text))
    expect(plainText(doc)).toEqual(text)
  })

  it('extracts text from mixed styles, lists, and line breaks', () => {
    const doc: RichDocument = {
      type: 'doc',
      content: [
        {
          type: 'paragraph',
          content: [
            { type: 'text', text: 'First', marks: [{ type: 'bold' }] },
            { type: 'text', text: ' phrase', marks: [{ type: 'italic' }] },
            { type: 'hardBreak' },
            { type: 'text', text: 'Second' },
          ],
        },
        {
          type: 'orderedList',
          attrs: { start: 1, type: null },
          content: [
            { type: 'listItem', content: fromPlainText('Task').content },
            { type: 'listItem', content: fromPlainText('Another task').content },
          ],
        },
      ],
    }
    expect(plainText(documentInput.parse(doc))).toEqual('First phrase\nSecond\nTask\nAnother task')
  })

  it('accepts a cleared description and rejects whitespace-only comments', () => {
    const empty = fromPlainText('   ')
    expect(documentInput.safeParse(empty).success).toBe(true)
    expect(
      boardCommand.safeParse({
        type: 'comment.create',
        cardId: crypto.randomUUID(),
        author: 'Guest',
        body: empty,
      }).success,
    ).toBe(false)
  })

  it('rejects unsupported nodes, attributes, marks, oversized and deeply nested content', () => {
    let nested: RichNode = { type: 'paragraph' }
    for (let i = 0; i < 5; i++) {
      nested = {
        type: 'bulletList',
        content: [{ type: 'listItem', content: [{ type: 'paragraph' }, nested] }],
      }
    }
    for (const node of [
      nested,
      { type: 'html', text: '<u>Heading</u>' },
      { type: 'paragraph', attrs: { style: 'color:red' } },
      { type: 'paragraph', content: [{ type: 'text', text: 'link', marks: [{ type: 'link' }] }] },
      { type: 'paragraph', content: [{ type: 'text', text: 'x'.repeat(8001) }] },
    ]) {
      expect(documentInput.safeParse({ type: 'doc', content: [node] }).success).toBe(false)
    }
  })
})
