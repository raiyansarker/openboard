import { and, eq, gt, sql } from 'drizzle-orm'
import type { Database } from '../db/boards'
import { boardGuests, boards, session, user } from '../db/schema'
import { avatarColor, boardName } from '../domain/model'

export type Recipient = { id: string; email: string; emailVerified: boolean }

// Apply this in the same statement as the protected content, including media.
// A guest URL alone never authorizes a query, even if public viewing is on.
export function guestScope(key: string, recipient: Recipient | undefined) {
  if (!recipient?.emailVerified) return sql`0`
  return sql`exists (select 1 from board_guests g where g.board_id=${boards.id}
    and g.id=${key} and g.user_id=${recipient.id} and g.email=${recipient.email.toLowerCase()}
    and g.role in ('viewer', 'editor'))`
}

// A request may have waited in the room behind other edits. Check the current
// account, grant and session again inside the room's serialization gate.
export async function guestActor(db: Database, boardId: string, key: string, sessionId: string) {
  const grant = await db
    .select({ id: boardGuests.id, name: user.name, role: boardGuests.role })
    .from(boardGuests)
    .innerJoin(user, eq(boardGuests.userId, user.id))
    .innerJoin(session, eq(session.userId, user.id))
    .where(
      and(
        eq(boardGuests.id, key),
        eq(boardGuests.boardId, boardId),
        eq(boardGuests.email, sql`lower(${user.email})`),
        eq(user.emailVerified, true),
        eq(session.id, sessionId),
        gt(session.expiresAt, new Date()),
      ),
    )
    .get()
  if (!grant) return
  return {
    role: grant.role,
    person: { id: grant.id, name: boardName(grant.name), color: avatarColor(grant.id) },
  }
}
