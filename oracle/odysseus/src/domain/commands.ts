import { z } from 'zod'
import {
  boardPatterns,
  boardTones,
  colors,
  covers,
  listColors,
  listIcons,
  reactions,
} from './model'
import { hasContent } from './rich-text'
import { id } from './ids'
import { documentInput } from './validate-document'

export { id } from './ids'
const title = z.string().trim().min(1, 'Enter a title.').max(100)
const color = z.enum(colors)
const listColor = z.enum(listColors)
const icon = z.enum(listIcons)
const cardTitle = z.string().trim().min(1, 'Enter a card title.').max(240)
const beforeId = id.nullable()
const label = z.strictObject({ name: z.string().trim().min(1).max(32), color })
const item = z.strictObject({ id, text: z.string().trim().min(1).max(240), done: z.boolean() })

export const createBoardInput = z.strictObject({
  title,
  template: z.enum(['kanban', 'blank']).default('kanban'),
})

const cardFields = z.strictObject({
  title: cardTitle,
  description: z.union([z.string().max(8000), documentInput]),
  labels: z
    .array(label)
    .max(6)
    .refine(
      (labels) => new Set(labels.map((v) => v.name.toLowerCase())).size === labels.length,
      'Label names must be unique.',
    ),
  cover: z.enum(covers).nullable(),
  photoCover: id.nullable(),
  dueDate: z.iso.date().nullable(),
  assigneeIds: z
    .array(
      z
        .string()
        .min(1)
        .max(64)
        .toLowerCase()
        .refine((value) => value === value.trim()),
    )
    .refine((ids) => new Set(ids).size === ids.length),
  assigneeId: z.string().trim().min(1).max(128).nullable(),
  completed: z.boolean(),
  checklist: z
    .array(item)
    .max(50)
    .refine(
      (items) => new Set(items.map((i) => i.id)).size === items.length,
      'Checklist item IDs must be unique.',
    ),
})

function oneAssignmentField(fields: { assigneeId?: string | null; assigneeIds?: string[] }) {
  return fields.assigneeId === undefined || fields.assigneeIds === undefined
}

export const boardCommand = z.discriminatedUnion('type', [
  z.strictObject({ type: z.literal('board.rename'), title }),
  z.strictObject({ type: z.literal('board.assign'), assigneeId: cardFields.shape.assigneeId }),
  z
    .strictObject({
      type: z.literal('board.design'),
      pattern: z.enum(boardPatterns).optional(),
      tone: z.enum(boardTones).optional(),
      cover: z.enum(covers).nullable().optional(),
    })
    .refine(
      ({ pattern, tone, cover }) =>
        pattern !== undefined || tone !== undefined || cover !== undefined,
    ),
  z.strictObject({ type: z.literal('board.cover') }),
  z.strictObject({ type: z.literal('board.cover.remove') }),
  z.strictObject({ type: z.literal('board.publish'), enabled: z.boolean() }),
  z.strictObject({ type: z.literal('board.delete') }),
  z.strictObject({
    type: z.literal('list.create'),
    title,
    color: listColor,
    icon: icon.default('none'),
  }),
  z
    .strictObject({
      type: z.literal('list.update'),
      id,
      title: title.optional(),
      color: listColor.optional(),
      icon: icon.optional(),
    })
    .refine(
      ({ title, color, icon }) => title !== undefined || color !== undefined || icon !== undefined,
    ),
  z.strictObject({ type: z.literal('list.move'), id, beforeId }),
  z.strictObject({ type: z.literal('list.delete'), id }),
  z
    .strictObject({
      type: z.literal('card.create'),
      listId: id,
      title: cardTitle,
      description: z.string().max(8000).optional(),
      labels: cardFields.shape.labels.optional(),
      cover: cardFields.shape.cover.optional(),
      // The cover photo arrives as a file beside the command, and this names it.
      photoCover: cardFields.shape.photoCover.optional(),
      dueDate: cardFields.shape.dueDate.optional(),
      assigneeId: cardFields.shape.assigneeId.optional(),
      assigneeIds: cardFields.shape.assigneeIds.optional(),
    })
    .refine(oneAssignmentField),
  z.strictObject({
    type: z.literal('card.update'),
    id,
    version: z.int().positive(),
    fields: cardFields
      .partial()
      .refine(oneAssignmentField)
      .refine((patch) => Object.keys(patch).length > 0),
  }),
  z.strictObject({ type: z.literal('card.move'), id, listId: id, beforeId }),
  z.strictObject({ type: z.literal('list.archive-completed'), id }),
  z.strictObject({ type: z.literal('cards.undo-archive'), revision: z.int().positive() }),
  z.strictObject({ type: z.literal('cards.restore-all'), revision: z.int().positive() }),
  z.strictObject({ type: z.literal('card.archive'), id, version: z.int().positive() }),
  z.strictObject({ type: z.literal('card.restore'), id, version: z.int().positive() }),
  z.strictObject({ type: z.literal('card.delete'), id }),
  z.strictObject({
    type: z.literal('comment.create'),
    cardId: id,
    author: z.string().trim().min(1).max(80).optional(),
    body: documentInput.refine(hasContent, 'Write a comment or add a photo first.'),
    parentId: id.optional(),
  }),
  z.strictObject({ type: z.literal('comment.delete'), cardId: id, id }),
  z.strictObject({
    type: z.literal('comment.react'),
    cardId: id,
    id,
    emoji: z.enum(reactions),
    author: z.string().trim().min(1).max(80).optional(),
    on: z.boolean(),
  }),
])

export type CreateBoardInput = z.input<typeof createBoardInput>
export type Command = z.infer<typeof boardCommand>
