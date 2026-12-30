import { env } from 'cloudflare:workers'
import { createServerFn } from '@tanstack/react-start'
import { getRequest, setResponseHeader } from '@tanstack/react-start/server'
import { and, desc, eq, gt, isNull, lt, or, type SQL } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/d1'
import { z } from 'zod'
import { coverOf } from '../components/board-design'
import {
  boardCovers,
  boardGuests,
  boards,
  cards,
  comments,
  lists,
  organization,
  user,
} from '../db/schema'
import { id } from '../domain/commands'
import { resolveDocumentMentions } from '../domain/rich-text'
import { signedIn } from './auth'
import { guestScope } from './guest-scope'

// Public reads never return a workspace snapshot. Select display fields only,
// with a fresh publication check in every query (including media and replies).
export const publicBoard = createServerFn({ method: 'GET' })
  .validator((key: string) => id.parse(key))
  .handler(async ({ data }) => {
    setResponseHeader('Cache-Control', 'no-store')
    return displayBoard(eq(boards.publicId, data))
  })

export const guestBoard = createServerFn({ method: 'GET' })
  .validator((key: string) => id.parse(key))
  .handler(async ({ data }) => {
    setResponseHeader('Cache-Control', 'private, no-store')
    const account = await signedIn(getRequest(), env)
    if (!account?.user.emailVerified) return null
    const grant = await drizzle(env.DB)
      .select({
        role: boardGuests.role,
        title: boards.title,
        invitedBy: user.name,
        organization: organization.name,
        userId: boardGuests.userId,
        expiresAt: boardGuests.expiresAt,
      })
      .from(boardGuests)
      .innerJoin(boards, eq(boards.id, boardGuests.boardId))
      .innerJoin(organization, eq(organization.id, boards.organizationId))
      .innerJoin(user, eq(user.id, boardGuests.inviterId))
      .where(
        and(
          eq(boardGuests.id, data),
          eq(boardGuests.email, account.user.email.toLowerCase()),
          or(
            eq(boardGuests.userId, account.user.id),
            and(isNull(boardGuests.userId), gt(boardGuests.expiresAt, Date.now())),
          ),
        ),
      )
      .get()
    if (!grant || (grant.role !== 'viewer' && grant.role !== 'editor')) return null
    if (!grant.userId)
      return {
        kind: 'pending' as const,
        title: grant.title,
        invitedBy: grant.invitedBy,
        organization: grant.organization,
        role: grant.role,
        expiresAt: grant.expiresAt,
      }
    const snapshot = await displayBoard(guestScope(data, account.user))
    return snapshot ? { kind: 'accepted' as const, role: grant.role, snapshot } : null
  })

async function displayBoard(published: SQL) {
  const db = drizzle(env.DB)
  const [[board], columns, items] = await db.batch([
    db
      .select({
        id: boards.id,
        title: boards.title,
        pattern: boards.pattern,
        tone: boards.tone,
        cover: boards.cover,
        coverVersion: boardCovers.updatedAt,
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
        version: cards.version,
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
  if (!board) return null
  // Derive the fallback picture without serializing the workspace board ID.
  const { id: _id, ...visible } = board
  for (const card of items) {
    if (card.descriptionDoc) card.descriptionDoc = resolveDocumentMentions(card.descriptionDoc)
  }
  return { board: { ...visible, cover: coverOf(board) }, columns, items }
}

export const publicComments = createServerFn({ method: 'GET' })
  .validator((input: { key: string; guest: boolean; cardId: string; before?: number }) =>
    z
      .strictObject({
        key: id,
        guest: z.boolean(),
        cardId: id,
        before: z.int().positive().optional(),
      })
      .parse(input),
  )
  .handler(async ({ data }) => {
    setResponseHeader('Cache-Control', 'no-store')
    const rows = await drizzle(env.DB)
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
          data.guest
            ? guestScope(data.key, (await signedIn(getRequest(), env))?.user)
            : eq(boards.publicId, data.key),
          eq(cards.id, data.cardId),
          data.before ? lt(comments.revision, data.before) : undefined,
        ),
      )
      .orderBy(desc(comments.revision))
      .limit(30)
    for (const row of rows) row.body = resolveDocumentMentions(row.body)
    return rows
  })
