import { env } from 'cloudflare:workers'
import { createServerFn } from '@tanstack/react-start'
import { setResponseHeader } from '@tanstack/react-start/server'
import { and, count, desc, eq, isNull, lte, sql } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/d1'
import { z } from 'zod'
import { boards, cards, emailConsents, notificationPreferences, notifications } from '../db/schema'
import { consentVersion, defaultPreferences, emailCategories } from '../domain/notifications'
import { mailConfig } from './invitation-mail'
import { currentWorkspace } from './scope'

export const getPreferences = createServerFn({ method: 'GET' }).handler(async () => {
  setResponseHeader('Cache-Control', 'private, no-store')
  const { userId, emailVerified } = await currentWorkspace()
  const row = await drizzle(env.DB)
    .select({
      assignmentsInApp: notificationPreferences.assignmentsInApp,
      assignmentEmail: notificationPreferences.assignmentEmail,
      mentionEmail: notificationPreferences.mentionEmail,
    })
    .from(notificationPreferences)
    .where(eq(notificationPreferences.userId, userId))
    .get()
  return {
    preferences: row ?? defaultPreferences,
    available: !!mailConfig(env, 'activity'),
    emailVerified,
  }
})

export const savePreference = createServerFn({ method: 'POST' })
  .validator(
    z.union([
      z.strictObject({ key: z.literal('assignmentsInApp'), enabled: z.boolean() }),
      z.strictObject({ key: z.enum(emailCategories), enabled: z.literal(false) }),
      z.strictObject({
        key: z.enum(emailCategories),
        enabled: z.literal(true),
        confirmedVersion: z.literal(consentVersion),
      }),
    ]),
  )
  .handler(async ({ data }) => {
    const { userId } = await currentWorkspace()
    const db = drizzle(env.DB)
    const patch = { [data.key]: data.enabled }
    const update = db
      .insert(notificationPreferences)
      .values({ userId, ...patch })
      .onConflictDoUpdate({ target: notificationPreferences.userId, set: patch })
    if (data.key === 'assignmentsInApp') {
      await update
    } else {
      await db.batch([
        update,
        db.insert(emailConsents).values({
          userId,
          category: data.key,
          enabled: data.enabled,
          version: consentVersion,
          createdAt: Date.now(),
        }),
      ])
    }
    return data
  })

export const getNotifications = createServerFn({ method: 'GET' }).handler(async () => {
  setResponseHeader('Cache-Control', 'private, no-store')
  const { memberId, organizationId } = await currentWorkspace()
  const db = drizzle(env.DB)
  const scope = and(
    eq(notifications.recipientId, memberId),
    eq(boards.organizationId, organizationId),
  )
  // D1 batch rows are keyed by column name. Keep every projection unique.
  const [items, [total]] = await db.batch([
    db
      .select({
        id: notifications.id,
        boardId: notifications.boardId,
        boardName: boards.title,
        cardId: notifications.cardId,
        cardTitle: sql<string | null>`${cards.title}`.as('card_title'),
        actor: notifications.actorName,
        kind: notifications.kind,
        createdAt: notifications.createdAt,
        readAt: notifications.readAt,
      })
      .from(notifications)
      .innerJoin(boards, eq(notifications.boardId, boards.id))
      .leftJoin(cards, and(eq(cards.id, notifications.cardId), eq(cards.boardId, boards.id)))
      .where(scope)
      .orderBy(desc(notifications.createdAt), desc(notifications.id))
      .limit(50),
    db
      .select({ n: count() })
      .from(notifications)
      .innerJoin(boards, eq(notifications.boardId, boards.id))
      .where(and(scope, isNull(notifications.readAt))),
  ])
  return { items, unread: total?.n ?? 0 }
})

export const readNotifications = createServerFn({ method: 'POST' })
  .validator(
    z.union([z.strictObject({ id: z.uuid() }), z.strictObject({ through: z.int().positive() })]),
  )
  .handler(async ({ data }) => {
    const { memberId } = await currentWorkspace()
    await drizzle(env.DB)
      .update(notifications)
      .set({ readAt: Date.now() })
      .where(
        and(
          eq(notifications.recipientId, memberId),
          isNull(notifications.readAt),
          'id' in data ? eq(notifications.id, data.id) : lte(notifications.createdAt, data.through),
        ),
      )
  })
