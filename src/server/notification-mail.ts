import { and, eq } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/d1'
import { LoopsClient } from 'loops'
import type { Notice } from '../db/notifications'
import { boards, cards, member, notificationPreferences, user } from '../db/schema'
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

// Recheck consent and access at dispatch. There is no email fallback for
// missing preferences, missing deployment configuration or a deleted account.
export async function deliverNotifications(env: MailEnv, notices: Notice[]) {
  const config = mailConfig(env, 'activity')
  if (!config) return
  const db = drizzle(env.DB)
  const loops = new LoopsClient(config.apiKey)
  for (const notice of notices) {
    try {
      const recipient = await db
        .select({
          email: user.email,
          emailVerified: user.emailVerified,
          role: member.role,
          preferences: notificationPreferences,
          boardName: boards.title,
          cardTitle: cards.title,
        })
        .from(member)
        .innerJoin(user, eq(member.userId, user.id))
        .innerJoin(notificationPreferences, eq(notificationPreferences.userId, user.id))
        .innerJoin(boards, eq(boards.organizationId, member.organizationId))
        .leftJoin(cards, and(eq(cards.boardId, boards.id), eq(cards.id, notice.cardId ?? '')))
        .where(and(eq(member.id, notice.recipientId), eq(boards.id, notice.boardId)))
        .get()
      if (!recipient) continue
      const payload = notificationPayload(notice, recipient, config.origin, config.transactionalId)
      if (payload) await loops.sendTransactionalEmail(payload)
    } catch {
      console.error('Notification delivery failed', notice.kind)
    }
  }
}
