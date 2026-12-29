import { env } from 'cloudflare:workers'
import { createServerFn } from '@tanstack/react-start'
import { setResponseHeader } from '@tanstack/react-start/server'
import { and, desc, eq, lt } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/d1'
import { z } from 'zod'
import { boardCovers, boards, cards, comments, lists } from '../db/schema'
import { id } from '../domain/commands'

// Public reads never return a workspace snapshot. Select display fields only,
// with a fresh publication check in every query (including media and replies).
export const publicBoard = createServerFn({ method: 'GET' })
  .validator((key: string) => id.parse(key))
  .handler(async ({ data }) => {
    setResponseHeader('Cache-Control', 'no-store')
    const db = drizzle(env.DB)
    const published = eq(boards.publicId, data)
    const [[board], columns, items] = await db.batch([
      db
        .select({
          id: boards.id,
          title: boards.title,
          pattern: boards.pattern,
          tone: boards.tone,
          cover: boards.cover,
          coverVersion: boardCovers.updatedAt,
          revision: boards.revision,
        })
        .from(boards)
        .leftJoin(boardCovers, eq(boardCovers.boardId, boards.id))
        .where(published),
      db
        .select({ id: lists.id, title: lists.title, icon: lists.icon, color: lists.color })
        .from(boards)
        .innerJoin(lists, eq(lists.boardId, boards.id))
        .where(published)
        .orderBy(lists.position),
      db
        .select({
          id: cards.id,
          listId: cards.listId,
          title: cards.title,
          description: cards.description,
          descriptionDoc: cards.descriptionDoc,
          commentCount: cards.commentCount,
          commentsRevision: cards.commentsRevision,
          labels: cards.labels,
          cover: cards.cover,
          photoCover: cards.photoCover,
          dueDate: cards.dueDate,
          completed: cards.completed,
          checklist: cards.checklist,
        })
        .from(boards)
        .innerJoin(cards, eq(cards.boardId, boards.id))
        .where(published)
        .orderBy(cards.listId, cards.position),
    ])
    return board ? { board, columns, items } : null
  })

export const publicComments = createServerFn({ method: 'GET' })
  .validator((input: { key: string; cardId: string; before?: number }) =>
    z.object({ key: id, cardId: id, before: z.int().positive().optional() }).parse(input),
  )
  .handler(async ({ data }) => {
    setResponseHeader('Cache-Control', 'no-store')
    return drizzle(env.DB)
      .select({
        id: comments.id,
        author: comments.author,
        body: comments.body,
        createdAt: comments.createdAt,
        parentId: comments.parentId,
        revision: comments.revision,
      })
      .from(boards)
      .innerJoin(cards, eq(cards.boardId, boards.id))
      .innerJoin(comments, eq(comments.cardId, cards.id))
      .where(
        and(
          eq(boards.publicId, data.key),
          eq(cards.id, data.cardId),
          data.before ? lt(comments.revision, data.before) : undefined,
        ),
      )
      .orderBy(desc(comments.revision))
      .limit(30)
  })
