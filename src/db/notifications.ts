import { and, eq, sql } from 'drizzle-orm'
import type { BatchItem } from 'drizzle-orm/batch'
import { channels, type NotificationKind } from '../domain/notifications'
import type { Participant } from '../domain/model'
import { can } from '../domain/permissions'
import type { Database } from './boards'
import {
  activityMail,
  boardNotificationSettings,
  boards,
  member,
  notifications,
  notificationPreferences,
} from './schema'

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
  const recipientsInApp: string[] = []
  if (!ids.length) return { writes, mail, recipientsInApp }
  const rows = await db
    .select({
      id: member.id,
      role: member.role,
      prefs: notificationPreferences,
      mute: boardNotificationSettings,
    })
    .from(member)
    .innerJoin(boards, eq(boards.organizationId, member.organizationId))
    .leftJoin(notificationPreferences, eq(notificationPreferences.userId, member.userId))
    .leftJoin(
      boardNotificationSettings,
      and(
        eq(boardNotificationSettings.memberId, member.id),
        eq(boardNotificationSettings.boardId, boards.id),
      ),
    )
    .where(
      and(
        eq(boards.id, boardId),
        sql`${member.id} in (select value from json_each(${JSON.stringify(ids)}))`,
      ),
    )
  const digests: (typeof activityMail.$inferInsert)[] = []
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
      const send = channels(kind, row.prefs ?? undefined, row.mute)
      if (send.inApp) {
        inbox.push(notice)
        recipientsInApp.push(row.id)
      }
      if (send.email) {
        const zone = row.prefs?.digestZone
        if (zone) digests.push({ ...notice, digestAt: nextDigest(createdAt, zone) })
        else mail.push(notice)
      }
    }
  }
  // Stay below D1's statement parameter limit even for a long mention list.
  for (let i = 0; i < inbox.length; i += 10)
    writes.push(db.insert(notifications).values(inbox.slice(i, i + 10)))
  for (let i = 0; i < digests.length; i += 7)
    writes.push(db.insert(activityMail).values(digests.slice(i, i + 7)))
  return { writes, mail, recipientsInApp }
}

// Calculate the next local 09:00. Resolve the offset at the delivery time
// as well as now, since a DST transition can occur overnight.
function nextDigest(now: number, zone: string) {
  const format = new Intl.DateTimeFormat('en-US', {
    timeZone: zone,
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
    hour: 'numeric',
    hourCycle: 'h23',
    minute: 'numeric',
    second: 'numeric',
  })
  function local(time: number) {
    const fields = Object.fromEntries(
      format.formatToParts(time).map((p) => [p.type, Number(p.value)]),
    )
    return Date.UTC(
      fields.year!,
      fields.month! - 1,
      fields.day!,
      fields.hour!,
      fields.minute!,
      fields.second!,
    )
  }
  const today = new Date(local(now))
  if (today.getUTCHours() >= 9) today.setUTCDate(today.getUTCDate() + 1)
  const target = today.setUTCHours(9, 0, 0, 0)
  let at = target
  for (let i = 0; i < 3; i++) at += target - local(at)
  return at
}
