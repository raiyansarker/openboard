import { z } from 'zod'
import { plainText, type RichDocument, type RichNode } from './rich-text'

const mark = z.strictObject({ type: z.enum(['bold', 'italic', 'strike']) })
const inline = z.discriminatedUnion('type', [
  z.strictObject({
    type: z.literal('text'),
    text: z.string().min(1),
    marks: z.array(mark).max(3).optional(),
  }),
  z.strictObject({ type: z.literal('hardBreak') }),
])
const paragraph = z.strictObject({
  type: z.literal('paragraph'),
  content: z.array(inline).optional(),
})

// Bound the depth before parsing. No HTML, CSS, links or embedded objects are stored.
function block(depth: number): z.ZodType<RichNode> {
  if (depth === 0) return paragraph
  const items = z
    .array(
      z.strictObject({
        type: z.literal('listItem'),
        content: z.tuple([paragraph], block(depth - 1)),
      }),
    )
    .min(1)
  return z.discriminatedUnion('type', [
    paragraph,
    z.strictObject({ type: z.literal('bulletList'), content: items }),
    z.strictObject({
      type: z.literal('orderedList'),
      content: items,
      attrs: z
        .strictObject({ start: z.int().min(1).max(999999999), type: z.null().optional() })
        .optional(),
    }),
  ])
}

export const documentInput: z.ZodType<RichDocument> = z
  .strictObject({
    type: z.literal('doc'),
    content: z.array(block(4)).min(1),
  })
  .refine((doc) => plainText(doc).length <= 8000, 'Keep the text under 8,000 characters.')
  .refine((doc) => JSON.stringify(doc).length <= 48000, 'Reduce the amount of formatting.')
