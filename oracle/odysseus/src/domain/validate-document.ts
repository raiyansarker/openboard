import { z } from 'zod'
import { id } from './ids'
import {
  textMarks,
  maxPhotos,
  photosIn,
  plainText,
  type RichDocument,
  type RichNode,
} from './rich-text'

const mark = z.strictObject({ type: z.enum(textMarks) })
const inline = z.discriminatedUnion('type', [
  z.strictObject({
    type: z.literal('text'),
    text: z.string().min(1),
    marks: z.array(mark).max(textMarks.length).optional(),
  }),
  z.strictObject({ type: z.literal('hardBreak') }),
  z.strictObject({
    type: z.literal('mention'),
    attrs: z.strictObject({
      memberId: z.string().min(1).max(128),
      name: z.string().min(1).max(80),
    }),
    marks: z.array(mark).max(textMarks.length).optional(),
  }),
])
const paragraph = z.strictObject({
  type: z.literal('paragraph'),
  content: z.array(inline).optional(),
})

// Only identifiers are accepted. The server checks ownership against the card.
const photo = z.strictObject({
  type: z.literal('image'),
  attrs: z.strictObject({ id, alt: z.string().max(160) }),
})

// Bound the depth before parsing. No arbitrary HTML, CSS or URLs.
function block(depth: number): z.ZodType<RichNode> {
  if (depth === 0) return z.discriminatedUnion('type', [paragraph, photo])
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
    photo,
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
  .refine((doc) => photosIn(doc).length <= maxPhotos, `Add up to ${maxPhotos} photos.`)
