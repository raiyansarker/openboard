import {
  blob,
  foreignKey,
  index,
  integer,
  sqliteTable,
  text,
  uniqueIndex,
} from 'drizzle-orm/sqlite-core'
import {
  boardPatterns,
  boardTones,
  type CheckItem,
  covers,
  type Label,
  listColors,
  listIcons,
  type Reaction,
} from '../domain/model'
import { photoTypes, type RichDocument } from '../domain/rich-text'

import { organization } from './auth-schema'

export * from './auth-schema'

export const boards = sqliteTable(
  'boards',
  {
    id: text('id').primaryKey(),
    organizationId: text('organization_id').references(() => organization.id, {
      onDelete: 'restrict',
    }),
    publicId: text('public_id'),
    title: text('title').notNull(),
    revision: integer('revision').notNull().default(0),
    createdAt: integer('created_at').notNull(),
    updatedAt: integer('updated_at').notNull(),
    pattern: text('pattern', { enum: boardPatterns }).notNull().default('dots'),
    tone: text('tone', { enum: boardTones }).notNull().default('paper'),
    cover: text('cover', { enum: covers }),
  },
  (t) => [
    uniqueIndex('board_public_id').on(t.publicId),
    index('board_organization').on(t.organizationId, t.updatedAt),
    uniqueIndex('board_recency').on(t.updatedAt, t.id),
  ],
)

export const lists = sqliteTable(
  'lists',
  {
    id: text('id').primaryKey(),
    boardId: text('board_id')
      .notNull()
      .references(() => boards.id, { onDelete: 'cascade' }),
    title: text('title').notNull(),
    color: text('color', { enum: listColors }).notNull(),
    icon: text('icon', { enum: listIcons }).notNull().default('none'),
    position: text('position').notNull(),
  },
  (t) => [
    uniqueIndex('list_order').on(t.boardId, t.position),
    uniqueIndex('list_board_id').on(t.boardId, t.id),
  ],
)

export const cards = sqliteTable(
  'cards',
  {
    id: text('id').primaryKey(),
    boardId: text('board_id').notNull(),
    listId: text('list_id').notNull(),
    position: text('position').notNull(),
    version: integer('version').notNull().default(1),
    title: text('title').notNull(),
    description: text('description').notNull().default(''),
    descriptionDoc: text('description_doc', { mode: 'json' }).$type<RichDocument>(),
    commentCount: integer('comment_count').notNull().default(0),
    commentsRevision: integer('comments_revision').notNull().default(0),
    labels: text('labels', { mode: 'json' }).$type<Label[]>().notNull().default([]),
    cover: text('cover', { enum: covers }),
    photoCover: text('photo_cover'),
    dueDate: text('due_date'),
    // An auth-side deletion must not mutate card content outside the room's
    // revision log. A missing membership is displayed as a former member.
    assigneeId: text('assignee_id'),
    completed: integer('completed', { mode: 'boolean' }).notNull().default(false),
    checklist: text('checklist', { mode: 'json' }).$type<CheckItem[]>().notNull().default([]),
  },
  (t) => [
    foreignKey({
      columns: [t.boardId, t.listId],
      foreignColumns: [lists.boardId, lists.id],
    }).onDelete('cascade'),
    uniqueIndex('card_order').on(t.boardId, t.listId, t.position),
    index('card_assignee').on(t.assigneeId, t.boardId),
  ],
)

export const comments = sqliteTable(
  'comments',
  {
    id: text('id').primaryKey(),
    cardId: text('card_id')
      .notNull()
      .references(() => cards.id, { onDelete: 'cascade' }),
    author: text('author').notNull(),
    // Older comments have only a display signature, which is not unique.
    memberId: text('member_id'),
    body: text('body', { mode: 'json' }).$type<RichDocument>().notNull(),
    createdAt: integer('created_at').notNull(),
    revision: integer('revision').notNull(),
    reactions: text('reactions', { mode: 'json' }).$type<Reaction[]>().notNull().default([]),
    // Threads stay one level deep: a reply to a reply points at the root.
    parentId: text('parent_id'),
  },
  (t) => [uniqueIndex('comment_order').on(t.cardId, t.revision)],
)

// One uploaded picture per board, kept apart from the board row so a snapshot
// read never drags the bytes along. updated_at doubles as the cache token.
export const boardCovers = sqliteTable('board_covers', {
  boardId: text('board_id')
    .primaryKey()
    .references(() => boards.id, { onDelete: 'cascade' }),
  mime: text('mime', { enum: photoTypes }).notNull(),
  data: blob('data').notNull(),
  updatedAt: integer('updated_at').notNull(),
})

export const photos = sqliteTable(
  'photos',
  {
    id: text('id').primaryKey(),
    cardId: text('card_id')
      .notNull()
      .references(() => cards.id, { onDelete: 'cascade' }),
    commentId: text('comment_id').references(() => comments.id, { onDelete: 'cascade' }),
    // The board revision that first stored these bytes. A reused upload ID
    // must never address a cached copy of an earlier, deleted photo.
    revision: integer('revision').notNull().default(0),
    mime: text('mime', { enum: photoTypes }).notNull(),
    data: blob('data').notNull(),
  },
  (t) => [index('photo_card').on(t.cardId), index('photo_comment').on(t.commentId)],
)
