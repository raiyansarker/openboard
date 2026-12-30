import { and, desc, eq, getTableColumns, lt } from 'drizzle-orm'
import type { DrizzleD1Database } from 'drizzle-orm/d1'
import type { CreateBoardInput } from '../domain/commands'
import {
  type Board,
  type BoardList,
  type CommentPage,
  type Snapshot,
  workflowLists,
} from '../domain/model'
import { between } from '../domain/order'
import { boardCovers, boards, cards, comments, lists } from './schema'

export type Database = DrizzleD1Database

// Ownership is a server-side constraint. Keep the wire format identical for creates, reads and events.
const { organizationId: _scope, ...boardFields } = getTableColumns(boards)

export async function directory(db: Database, organizationId: string): Promise<Board[]> {
  const rows = await db
    .select({ board: boardFields, coverVersion: boardCovers.updatedAt })
    .from(boards)
    .leftJoin(boardCovers, eq(boardCovers.boardId, boards.id))
    .where(eq(boards.organizationId, organizationId))
    .orderBy(desc(boards.updatedAt), desc(boards.id))
  return rows.map(({ board, coverVersion }) => ({ ...board, coverVersion: coverVersion ?? null }))
}

export function findBoard(db: Database, id: string) {
  return db.select(boardFields).from(boards).where(eq(boards.id, id)).get()
}

export async function loadBoard(
  db: Database,
  id: string,
  organizationId: string,
): Promise<Snapshot | null> {
  // A single D1 batch keeps the revision, list order and cards consistent.
  const [[board], boardLists, boardCards, cover] = await db.batch([
    db
      .select(boardFields)
      .from(boards)
      .where(and(eq(boards.id, id), eq(boards.organizationId, organizationId))),
    db.select().from(lists).where(eq(lists.boardId, id)).orderBy(lists.position),
    db.select().from(cards).where(eq(cards.boardId, id)).orderBy(cards.listId, cards.position),
    db
      .select({ updatedAt: boardCovers.updatedAt })
      .from(boardCovers)
      .where(eq(boardCovers.boardId, id)),
  ])
  if (!board) return null
  return {
    board: { ...board, coverVersion: cover[0]?.updatedAt ?? null },
    lists: boardLists,
    cards: boardCards,
  }
}

export async function createBoard(
  db: Database,
  input: CreateBoardInput,
  organizationId: string,
): Promise<Snapshot> {
  const now = Date.now()
  const board: Board = {
    id: crypto.randomUUID(),
    title: input.title,
    revision: 0,
    createdAt: now,
    updatedAt: now,
    pattern: 'dots',
    tone: 'paper',
    cover: null,
    coverVersion: null,
    publicId: null,
    assigneeId: null,
  }
  const insert = db.insert(boards).values({ ...board, organizationId })
  const initial: BoardList[] = []
  if (input.template !== 'blank') {
    for (const list of workflowLists) {
      const position = between(initial.at(-1)?.position ?? null, null)
      initial.push({ ...list, id: crypto.randomUUID(), boardId: board.id, position })
    }
  }
  if (initial.length) await db.batch([insert, db.insert(lists).values(initial)])
  else await insert
  return { board, lists: initial, cards: [] }
}

export async function loadComments(
  db: Database,
  boardId: string,
  cardId: string,
  before?: number,
): Promise<CommentPage | null> {
  const limit = 30
  const [[card], rows] = await db.batch([
    db
      .select({ id: cards.id })
      .from(cards)
      .where(and(eq(cards.boardId, boardId), eq(cards.id, cardId))),
    db
      .select()
      .from(comments)
      .where(and(eq(comments.cardId, cardId), before ? lt(comments.revision, before) : undefined))
      .orderBy(desc(comments.revision))
      .limit(limit + 1),
  ])
  if (!card) return null
  return { items: rows.slice(0, limit), more: rows.length > limit }
}
