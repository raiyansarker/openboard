import { signalInboxes } from './inbox-room'
import { env, waitUntil } from 'cloudflare:workers'
import { createServerFn } from '@tanstack/react-start'
import { setResponseHeader } from '@tanstack/react-start/server'
import { and, count, desc, eq, inArray, isNull, lt, lte, or, sql } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/d1'
import { z } from 'zod'
import {
  activityMail,
  member,
  boardNotificationSettings as overrides,
  boards,
  cards,
  emailConsents,
  notificationPreferences,
  notifications,
} from '../db/schema'
import { consentVersion, defaultPreferences, emailCategories } from '../domain/notifications'
import { mailConfig } from './invitation-mail'
import { currentWorkspace } from './scope'

export const getPreferences = createServerFn({ method: 'GET' }).handler(async () => {
  setResponseHeader('Cache-Control', 'private, no-store')
  const { userId, emailVerified, memberId, organizationId } = await currentWorkspace()
  const row = await drizzle(env.DB)
    .select({
      digestZone: notificationPreferences.digestZone,
      assignmentsInApp: notificationPreferences.assignmentsInApp,
      assignmentEmail: notificationPreferences.assignmentEmail,
      mentionEmail: notificationPreferences.mentionEmail,
    })
    .from(notificationPreferences)
    .where(eq(notificationPreferences.userId, userId))
    .get()
  return {
    preferences: row
      ? {
          assignmentsInApp: row.assignmentsInApp,
          assignmentEmail: row.assignmentEmail,
          mentionEmail: row.mentionEmail,
        }
      : defaultPreferences,
    digestZone: row?.digestZone ?? null,
    digestAvailable: !!mailConfig(env, 'digest'),
    boardOptions: await drizzle(env.DB)
      .select({
        id: boards.id,
        title: boards.title,
        muteEmails: overrides.muteEmails,
        muteAssignments: overrides.muteAssignments,
      })
      .from(boards)
      .leftJoin(overrides, and(eq(overrides.boardId, boards.id), eq(overrides.memberId, memberId)))
      .where(eq(boards.organizationId, organizationId))
      .orderBy(boards.title, boards.id),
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
        ...(!data.enabled
          ? [
              db
                .delete(activityMail)
                .where(
                  and(
                    inArray(
                      activityMail.recipientId,
                      db.select({ id: member.id }).from(member).where(eq(member.userId, userId)),
                    ),
                    inArray(
                      activityMail.kind,
                      data.key === 'assignmentEmail'
                        ? ['board', 'card']
                        : ['description', 'comment', 'reply', 'chat'],
                    ),
                  ),
                ),
            ]
          : []),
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

// A tab can outlive an organization switch in another tab. Never read or
// acknowledge the new membership's activity from the previous workspace.
async function inbox(member: string) {
  const { memberId, organizationId } = await currentWorkspace()
  if (memberId !== member) throw new Response(null, { status: 409 })
  setResponseHeader('Cache-Control', 'private, no-store')
  const db = drizzle(env.DB)
  const scope = and(
    eq(notifications.recipientId, memberId),
    eq(boards.organizationId, organizationId),
  )
  const unread = db
    .select({ n: count() })
    .from(notifications)
    .innerJoin(boards, eq(notifications.boardId, boards.id))
    .where(and(scope, isNull(notifications.readAt)))
  return { db, scope, unread, memberId }
}

const membership = z.string().min(1)
export const unreadCount = createServerFn({ method: 'GET' })
  .validator(membership)
  .handler(async ({ data }) => {
    const { unread } = await inbox(data)
    return (await unread.get())?.n ?? 0
  })

const pageSize = 25
export const getNotifications = createServerFn({ method: 'GET' })
  .validator(
    z.strictObject({
      member: membership,
      unreadOnly: z.boolean(),
      before: z.strictObject({ createdAt: z.int().positive(), id: z.uuid() }).optional(),
    }),
  )
  .handler(async ({ data }) => {
    const { db, scope, unread } = await inbox(data.member)
    const { before } = data
    const older =
      before &&
      or(
        lt(notifications.createdAt, before.createdAt),
        and(eq(notifications.createdAt, before.createdAt), lt(notifications.id, before.id)),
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
        .where(and(scope, older, data.unreadOnly ? isNull(notifications.readAt) : undefined))
        .orderBy(desc(notifications.createdAt), desc(notifications.id))
        .limit(pageSize + 1),
      unread,
    ])
    return {
      items: items.slice(0, pageSize),
      hasMore: items.length > pageSize,
      unread: total?.n ?? 0,
    }
  })

export const readNotifications = createServerFn({ method: 'POST' })
  .validator(
    z.union([
      z.strictObject({
        member: membership,
        ids: z.array(z.uuid()).min(1).max(pageSize),
        read: z.boolean(),
      }),
      z.strictObject({ member: membership, through: z.int().positive() }),
    ]),
  )
  .handler(async ({ data }) => {
    const { db, memberId } = await inbox(data.member)
    const selected = 'ids' in data
    await db
      .update(notifications)
      .set({ readAt: selected && !data.read ? null : Date.now() })
      .where(
        and(
          eq(notifications.recipientId, memberId),
          selected
            ? inArray(notifications.id, data.ids)
            : and(isNull(notifications.readAt), lte(notifications.createdAt, data.through)),
        ),
      )
    waitUntil(signalInboxes(env, [memberId]))
  })

export const setDigestZone = createServerFn({ method: 'POST' })
  .validator(
    z
      .string()
      .max(100)
      .refine((zone) => {
        try {
          new Intl.DateTimeFormat('en', { timeZone: zone }).resolvedOptions()
          return true
        } catch {
          return false
        }
      })
      .nullable(),
  )
  .handler(async ({ data }) => {
    const { userId } = await currentWorkspace()
    if (data && !mailConfig(env, 'digest')) throw new Error('Digest delivery is unavailable.')
    await drizzle(env.DB)
      .insert(notificationPreferences)
      .values({ userId, digestZone: data })
      .onConflictDoUpdate({ target: notificationPreferences.userId, set: { digestZone: data } })
    return data
  })

export const saveBoardMute = createServerFn({ method: 'POST' })
  .validator(
    z.strictObject({
      boardId: z.string().min(1).max(128),
      muteAssignments: z.boolean(),
      muteEmails: z.boolean(),
    }),
  )
  .handler(async ({ data }) => {
    const { memberId, organizationId } = await currentWorkspace()
    const db = drizzle(env.DB)
    const board = await db
      .select({ id: boards.id })
      .from(boards)
      .where(and(eq(boards.id, data.boardId), eq(boards.organizationId, organizationId)))
      .get()
    if (!board) throw new Error('Board unavailable.')
    const scope = and(eq(overrides.boardId, board.id), eq(overrides.memberId, memberId))
    if (!data.muteAssignments && !data.muteEmails) await db.delete(overrides).where(scope)
    else {
      const save = db
        .insert(overrides)
        .values({ ...data, memberId })
        .onConflictDoUpdate({
          target: [overrides.memberId, overrides.boardId],
          set: { muteEmails: data.muteEmails, muteAssignments: data.muteAssignments },
        })
      if (data.muteEmails)
        await db.batch([
          save,
          db
            .delete(activityMail)
            .where(and(eq(activityMail.boardId, board.id), eq(activityMail.recipientId, memberId))),
        ])
      else await save
    }
    return data
  })
