import { and, eq, sql } from 'drizzle-orm'
import { boardName } from '../domain/model'
import { can } from '../domain/permissions'
import { mentionIds, resolveDocumentMentions, type RichDocument } from '../domain/rich-text'
import type { Database } from './boards'
import { boards, member, user } from './schema'

export async function mentionNames(db: Database, boardId: string, ids: string[]) {
  const rows = await db
    .select({ id: member.id, name: user.name, role: member.role })
    .from(boards)
    .innerJoin(member, eq(member.organizationId, boards.organizationId))
    .innerJoin(user, eq(user.id, member.userId))
    .where(
      and(
        eq(boards.id, boardId),
        sql`${member.id} in (select value from json_each(${JSON.stringify(ids)}))`,
      ),
    )
  return new Map(
    rows.filter((row) => can(row.role, 'board.read')).map((row) => [row.id, boardName(row.name)]),
  )
}

export async function checkedDocument(db: Database, boardId: string, doc: RichDocument) {
  const ids = mentionIds(doc)
  if (!ids.length) return doc
  return resolveDocumentMentions(doc, await mentionNames(db, boardId, ids))
}
