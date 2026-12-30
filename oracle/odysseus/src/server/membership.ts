import { sql } from 'drizzle-orm'
import type { session } from '../db/auth-schema'

// HTTP requests supply the authenticated session values. Live rooms resolve
// many sessions at once and pass the corresponding columns instead.
export function activeMembershipId(
  userId: string | typeof session.userId,
  active: string | null | typeof session.activeOrganizationId,
) {
  return sql<string>`coalesce(
    (select m.id from member m where m.user_id=${userId} and m.organization_id=${active}
      order by m.created_at, m.id limit 1),
    (select m.id from member m where m.user_id=${userId} order by m.created_at, m.id limit 1)
  )`
}
