import { and, eq, lte } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/d1'
import { LoopsClient } from 'loops'
import type { Notice } from '../db/notifications'
import {
  activityMail as digests,
  boardNotificationSettings,
  boards,
  cards,
  member,
  notificationPreferences,
  user,
} from '../db/schema'
import { activity, channels, notificationSearch, type Preferences } from '../domain/notifications'
import { can } from '../domain/permissions'
import { display, mailConfig, type MailEnv } from './invitation-mail'

type Destination = {
  email: string
  emailVerified: boolean
  role: string
  preferences: Preferences
  boardName: string
  cardTitle: string | null
}

export function notificationPayload(
  notice: Notice,
  person: Destination,
  origin: string,
  transactionalId: string,
) {
  if (
    !person.emailVerified ||
    !can(person.role, 'board.read') ||
    !channels(notice.kind, person.preferences).email
  )
    return
  if (notice.cardId && !person.cardTitle) return
  const link = new URL('/b/' + encodeURIComponent(notice.boardId), origin)
  for (const [key, value] of Object.entries(
    notificationSearch(notice.kind, notice.cardId ?? null),
  )) {
    if (value !== undefined) link.searchParams.set(key, String(value))
  }
  return {
    email: person.email,
    transactionalId,
    addToAudience: false,
    headers: { 'Idempotency-Key': notice.id },
    dataVariables: {
      appUrl: origin,
      activityUrl: link.href,
      actorName: display(notice.actorName, 'A teammate'),
      action: activity[notice.kind],
      title: display(person.cardTitle ?? person.boardName, 'OpenBoard'),
      boardName: display(person.boardName, 'Your board'),
    },
  }
}

// Immediate activity mail runs once in the room's waitUntil task. A provider
// failure cannot roll back the board change or schedule a second send.
export async function deliverNotifications(env: MailEnv, notices: Notice[]) {
  const config = mailConfig(env, 'activity')
  if (!config) return
  const db = drizzle(env.DB)
  const loops = new LoopsClient(config.apiKey)
  for (const notice of notices) {
    try {
      const person = await db
        .select({
          email: user.email,
          emailVerified: user.emailVerified,
          role: member.role,
          preferences: notificationPreferences,
          muteEmails: boardNotificationSettings.muteEmails,
          boardName: boards.title,
          cardTitle: cards.title,
        })
        .from(member)
        .innerJoin(user, eq(member.userId, user.id))
        .innerJoin(notificationPreferences, eq(notificationPreferences.userId, user.id))
        .innerJoin(boards, eq(boards.organizationId, member.organizationId))
        .leftJoin(cards, and(eq(cards.boardId, boards.id), eq(cards.id, notice.cardId ?? '')))
        .leftJoin(
          boardNotificationSettings,
          and(
            eq(boardNotificationSettings.memberId, member.id),
            eq(boardNotificationSettings.boardId, boards.id),
          ),
        )
        .where(and(eq(member.id, notice.recipientId), eq(boards.id, notice.boardId)))
        .get()
      if (!person || person.muteEmails) continue
      const payload = notificationPayload(notice, person, config.origin, config.transactionalId)
      if (payload) await loops.sendTransactionalEmail(payload)
    } catch {
      console.error('Activity email failed', notice.kind)
    }
  }
}

// Only digest subscribers accumulate references. Consume each due group
// before contacting Loops so overlapping cron runs cannot resend it.
export async function deliverDigests(env: MailEnv) {
  const config = mailConfig(env, 'digest')
  if (!config) return
  const db = drizzle(env.DB)
  const loops = new LoopsClient(config.apiKey)
  const due = await db
    .selectDistinct({ recipient: digests.recipientId, at: digests.digestAt })
    .from(digests)
    .where(lte(digests.digestAt, Date.now()))
    .orderBy(digests.digestAt)
    .limit(25)
  for (const { recipient, at } of due) {
    const scope = and(eq(digests.recipientId, recipient), eq(digests.digestAt, at))
    const rows = await db
      .select({
        notice: digests,
        email: user.email,
        emailVerified: user.emailVerified,
        role: member.role,
        preferences: notificationPreferences,
        muteEmails: boardNotificationSettings.muteEmails,
        boardName: boards.title,
        cardTitle: cards.title,
      })
      .from(digests)
      .innerJoin(member, eq(member.id, digests.recipientId))
      .innerJoin(user, eq(member.userId, user.id))
      .innerJoin(notificationPreferences, eq(notificationPreferences.userId, user.id))
      .innerJoin(
        boards,
        and(eq(boards.id, digests.boardId), eq(boards.organizationId, member.organizationId)),
      )
      .leftJoin(cards, and(eq(cards.boardId, boards.id), eq(cards.id, digests.cardId)))
      .leftJoin(
        boardNotificationSettings,
        and(
          eq(boardNotificationSettings.memberId, member.id),
          eq(boardNotificationSettings.boardId, boards.id),
        ),
      )
      .where(scope)
      .orderBy(digests.createdAt, digests.id)
    const consumed = await db.delete(digests).where(scope).returning({ id: digests.id })
    const ids = new Set(consumed.map((row) => row.id))
    const messages = rows.flatMap((row) => {
      if (!ids.has(row.notice.id) || row.muteEmails) return []
      const message = notificationPayload(row.notice, row, config.origin, config.transactionalId)
      return message ? [message] : []
    })
    const first = messages[0]
    if (!first) continue
    try {
      await loops.sendTransactionalEmail({
        ...first,
        dataVariables: {
          appUrl: config.origin,
          items: messages.map((message) => message.dataVariables),
        },
      })
    } catch {
      console.error('Daily digest failed')
    }
  }
}
