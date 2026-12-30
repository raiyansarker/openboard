import { and, eq, sql } from 'drizzle-orm'
import type { BatchItem } from 'drizzle-orm/batch'
import { channels, type NotificationKind } from '../domain/notifications'
import type { Participant } from '../domain/model'
import { can } from '../domain/permissions'
import type { Database } from './boards'
import { boards, member, notifications, notificationPreferences } from './schema'

export type Activity = {
  kind: NotificationKind
  recipients: string[]
  cardId?: string
  commentId?: string
}
export type Notice = typeof notifications.$inferInsert

// Resolve the membership and the person's preferences for this event only.
// No client-supplied actor, address or preference enters the delivery queue.
export async function prepareNotices(
  db: Database,
  boardId: string,
  actor: Participant,
  events: Activity[],
) {
  const ids = [...new Set(events.flatMap((event) => event.recipients))].filter(
    (id) => id !== actor.id,
  )
  const writes: BatchItem<'sqlite'>[] = []
  const mail: Notice[] = []
  if (!ids.length) return { writes, mail }
  const rows = await db
    .select({ id: member.id, role: member.role, prefs: notificationPreferences })
    .from(member)
    .innerJoin(boards, eq(boards.organizationId, member.organizationId))
    .leftJoin(notificationPreferences, eq(notificationPreferences.userId, member.userId))
    .where(
      and(
        eq(boards.id, boardId),
        sql`${member.id} in (select value from json_each(${JSON.stringify(ids)}))`,
      ),
    )
  const inbox: Notice[] = []
  const createdAt = Date.now()
  for (const { recipients, kind, cardId, commentId } of events) {
    const targets = new Set(recipients)
    for (const row of rows) {
      if (!targets.has(row.id) || !can(row.role, 'board.read')) continue
      const notice = {
        id: crypto.randomUUID(),
        recipientId: row.id,
        actorName: actor.name,
        kind,
        boardId,
        cardId,
        commentId,
        createdAt,
      }
      const send = channels(kind, row.prefs ?? undefined)
      if (send.inApp) inbox.push(notice)
      if (send.email) mail.push(notice)
    }
  }
  // Stay below D1's statement parameter limit even for a long mention list.
  for (let i = 0; i < inbox.length; i += 10)
    writes.push(db.insert(notifications).values(inbox.slice(i, i + 10)))
  return { writes, mail }
}
