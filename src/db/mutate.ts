import { and, desc, eq, inArray, isNull, lt, ne, notInArray, or, type SQL } from 'drizzle-orm'
import type { BatchItem } from 'drizzle-orm/batch'
import type { Command } from '../domain/commands'
import type { Board, BoardEvent, BoardList, Card, Change } from '../domain/model'
import { between } from '../domain/order'
import { type PhotoUpload, photosIn, plainText, type RichDocument } from '../domain/rich-text'
import { type Database, findBoard } from './boards'
import { boardCovers, boards, cards, comments, lists, photos } from './schema'

export class BoardError extends Error {
  constructor(
    readonly status: 400 | 404 | 409,
    message: string,
  ) {
    super(message)
  }
}

async function positionFor(
  db: Database,
  table: typeof cards | typeof lists,
  scope: readonly [SQL, ...SQL[]],
  beforeId: string | null,
  movingId?: string,
) {
  const eligible = and(...scope, movingId ? ne(table.id, movingId) : undefined)
  let right: string | null = null
  if (beforeId) {
    const next = await db
      .select({ position: table.position })
      .from(table)
      .where(and(eligible, eq(table.id, beforeId)))
      .get()
    if (!next) throw new BoardError(409, 'The destination changed. Choose a new position.')
    right = next.position
  }
  const previous = await db
    .select({ position: table.position })
    .from(table)
    .where(and(eligible, right ? lt(table.position, right) : undefined))
    .orderBy(desc(table.position))
    .limit(1)
    .get()
  return between(previous?.position ?? null, right)
}

// Only the board's Durable Object calls this function, under its concurrency gate.
export async function mutate(
  db: Database,
  boardId: string,
  command: Command,
  files: PhotoUpload[] = [],
): Promise<BoardEvent> {
  const [current, cover] = await Promise.all([
    findBoard(db, boardId),
    db
      .select({ updatedAt: boardCovers.updatedAt })
      .from(boardCovers)
      .where(eq(boardCovers.boardId, boardId))
      .get(),
  ])
  if (!current) throw new BoardError(404, 'Board not found.')
  const board: Board = {
    ...current,
    coverVersion: cover?.updatedAt ?? null,
    revision: current.revision + 1,
    updatedAt: Date.now(),
  }
  const listScope = [eq(lists.boardId, boardId)] as const
  const listMatch = (id: string) => and(...listScope, eq(lists.id, id))
  const cardScope = (listId: string) =>
    [eq(cards.boardId, boardId), eq(cards.listId, listId)] as const
  const cardMatch = (id: string) => and(eq(cards.boardId, boardId), eq(cards.id, id))

  async function getList(id: string) {
    const list = await db.select().from(lists).where(listMatch(id)).get()
    if (!list) throw new BoardError(404, 'List not found on this board.')
    return list
  }

  async function getCard(id: string) {
    const card = await db.select().from(cards).where(cardMatch(id)).get()
    if (!card) throw new BoardError(404, 'Card not found on this board.')
    return card
  }

  async function commit(change: Change, ...writes: BatchItem<'sqlite'>[]): Promise<BoardEvent> {
    const bump = db
      .update(boards)
      .set({
        revision: board.revision,
        updatedAt: board.updatedAt,
        title: board.title,
        pattern: board.pattern,
        tone: board.tone,
        cover: board.cover,
      })
      .where(eq(boards.id, boardId))
    // D1 batches are transactional. A failed write must never consume a revision.
    await db.batch([bump, ...writes])
    return { type: 'change', board, change }
  }

  // A document can keep its own images or attach new uploads. Never let
  // an ID from another card or a comment stand in for an uploaded file.
  async function photoWrites(
    cardId: string,
    commentId: string | null,
    document: RichDocument | null,
  ): Promise<BatchItem<'sqlite'>[]> {
    const ids = photosIn(document).map(({ attrs }) => attrs.id)
    const stored = ids.length
      ? await db
          .select({ id: photos.id, cardId: photos.cardId, commentId: photos.commentId })
          .from(photos)
          .where(inArray(photos.id, ids))
      : []
    for (const id of ids) {
      const previous = stored.find((photo) => photo.id === id)
      if (files.some((file) => file.id === id)) {
        if (previous) throw new BoardError(409, 'This photo ID is already in use.')
      } else if (!previous || previous.cardId !== cardId || previous.commentId !== commentId) {
        throw new BoardError(400, 'Attach the missing photo before saving.')
      }
    }
    const writes: BatchItem<'sqlite'>[] = []
    if (!commentId) {
      writes.push(
        db
          .delete(photos)
          .where(
            and(
              eq(photos.cardId, cardId),
              isNull(photos.commentId),
              ids.length ? notInArray(photos.id, ids) : undefined,
            ),
          ),
      )
    }
    if (files.length) {
      writes.push(
        db.insert(photos).values(
          files.map((file) => ({
            ...file,
            cardId,
            commentId,
            revision: board.revision,
          })),
        ),
      )
    }
    return writes
  }

  switch (command.type) {
    case 'board.rename': {
      board.title = command.title
      return commit({ kind: 'board.update' })
    }
    case 'board.design': {
      const { type: _type, ...patch } = command
      Object.assign(board, patch)
      return commit({ kind: 'board.update' })
    }
    case 'board.cover': {
      const file = files[0]
      if (!file) throw new BoardError(400, 'Choose a photo for the board.')
      const updatedAt = Date.now()
      board.coverVersion = updatedAt
      return commit(
        { kind: 'board.update' },
        db
          .insert(boardCovers)
          .values({ boardId, mime: file.mime, data: file.data, updatedAt })
          .onConflictDoUpdate({
            target: boardCovers.boardId,
            set: { mime: file.mime, data: file.data, updatedAt },
          }),
      )
    }
    case 'board.cover.remove': {
      board.coverVersion = null
      return commit(
        { kind: 'board.update' },
        db.delete(boardCovers).where(eq(boardCovers.boardId, boardId)),
      )
    }
    case 'board.delete': {
      await db.delete(boards).where(eq(boards.id, boardId))
      return { type: 'change', board, change: { kind: 'board.delete' } }
    }
    case 'list.create': {
      const list: BoardList = {
        id: crypto.randomUUID(),
        boardId,
        title: command.title,
        color: command.color,
        icon: command.icon,
        position: await positionFor(db, lists, listScope, null),
      }
      return commit({ kind: 'list.put', list }, db.insert(lists).values(list))
    }
    case 'list.update': {
      const { type: _type, id, ...patch } = command
      const existing = await getList(id)
      return commit(
        { kind: 'list.put', list: { ...existing, ...patch } },
        db.update(lists).set(patch).where(listMatch(id)),
      )
    }
    case 'list.move': {
      const existing = await getList(command.id)
      const patch = {
        position: await positionFor(db, lists, listScope, command.beforeId, command.id),
      }
      return commit(
        { kind: 'list.put', list: { ...existing, ...patch } },
        db.update(lists).set(patch).where(listMatch(command.id)),
      )
    }
    case 'list.delete': {
      await getList(command.id)
      return commit(
        { kind: 'list.delete', id: command.id },
        db.delete(lists).where(listMatch(command.id)),
      )
    }
    case 'card.create': {
      await getList(command.listId)
      if (files.length > 1) throw new BoardError(400, 'Choose one photo for the card.')
      const file = files[0]
      if (
        file &&
        (await db.select({ id: photos.id }).from(photos).where(eq(photos.id, file.id)).get())
      )
        throw new BoardError(409, 'This photo ID is already in use.')
      const card: Card = {
        id: crypto.randomUUID(),
        boardId,
        listId: command.listId,
        title: command.title,
        position: await positionFor(db, cards, cardScope(command.listId), null),
        version: 1,
        description: '',
        descriptionDoc: null,
        commentCount: 0,
        commentsRevision: 0,
        labels: command.labels ?? [],
        cover: command.cover ?? null,
        checklist: [],
        dueDate: command.dueDate ?? null,
        completed: false,
        photoCover: file?.id ?? null,
      }
      const writes: BatchItem<'sqlite'>[] = [db.insert(cards).values(card)]
      if (file)
        writes.push(
          db
            .insert(photos)
            .values({ ...file, cardId: card.id, commentId: null, revision: board.revision }),
        )
      return commit({ kind: 'card.put', card }, ...writes)
    }
    case 'card.move': {
      const existing = await getCard(command.id)
      if (existing.listId !== command.listId) await getList(command.listId)
      const patch = {
        listId: command.listId,
        position: await positionFor(
          db,
          cards,
          cardScope(command.listId),
          command.beforeId,
          command.id,
        ),
      }
      return commit(
        { kind: 'card.put', card: { ...existing, ...patch } },
        db.update(cards).set(patch).where(cardMatch(command.id)),
      )
    }
    case 'card.update': {
      const existing = await getCard(command.id)
      if (existing.version !== command.version) {
        throw new BoardError(
          409,
          'This card was edited elsewhere. Reload its details and try again.',
        )
      }
      // Moving a card never invalidates an open editor or changes the content version.
      const { description, ...fields } = command.fields
      const patch = {
        ...fields,
        ...(description === undefined
          ? {}
          : typeof description === 'string'
            ? { description, descriptionDoc: null }
            : { description: plainText(description), descriptionDoc: description }),
        version: existing.version + 1,
      }
      return commit(
        { kind: 'card.put', card: { ...existing, ...patch } },
        db.update(cards).set(patch).where(cardMatch(command.id)),
        ...(description === undefined
          ? []
          : await photoWrites(
              command.id,
              null,
              typeof description === 'string' ? null : description,
            )),
      )
    }
    case 'comment.create':
    case 'comment.delete': {
      const existing = await getCard(command.cardId)
      const creating = command.type === 'comment.create'
      let parentId: string | null = null
      if (creating && command.parentId) {
        const parent = await db
          .select({ id: comments.id, parentId: comments.parentId })
          .from(comments)
          .where(and(eq(comments.id, command.parentId), eq(comments.cardId, existing.id)))
          .get()
        if (!parent) throw new BoardError(404, 'That comment is not on this card.')
        // Threads stay one level deep, so a reply to a reply joins the root thread.
        parentId = parent.parentId ?? parent.id
      }
      let removed = 1
      if (!creating) {
        const replies = await db
          .select({ id: comments.id })
          .from(comments)
          .where(eq(comments.parentId, command.id))
        removed += replies.length
      }
      const patch = {
        commentCount: Math.max(0, existing.commentCount + (creating ? 1 : -removed)),
        commentsRevision: board.revision,
      }
      let write: BatchItem<'sqlite'>
      let attachments: BatchItem<'sqlite'>[] = []
      if (creating) {
        const commentId = crypto.randomUUID()
        attachments = await photoWrites(existing.id, commentId, command.body)
        write = db.insert(comments).values({
          id: commentId,
          cardId: existing.id,
          author: command.author,
          body: command.body,
          createdAt: board.updatedAt,
          revision: board.revision,
          parentId,
        })
      } else {
        const match = and(eq(comments.id, command.id), eq(comments.cardId, existing.id))
        const comment = await db.select({ id: comments.id }).from(comments).where(match).get()
        if (!comment) throw new BoardError(404, 'Comment not found on this card.')
        write = db
          .delete(comments)
          .where(
            and(eq(comments.cardId, existing.id), or(match, eq(comments.parentId, command.id))),
          )
      }
      // Keep the discussion cursor separate from the card editor's content version.
      return commit(
        { kind: 'card.put', card: { ...existing, ...patch } },
        write,
        db.update(cards).set(patch).where(cardMatch(existing.id)),
        ...attachments,
      )
    }
    case 'comment.react': {
      const existing = await getCard(command.cardId)
      const match = and(eq(comments.id, command.id), eq(comments.cardId, existing.id))
      const comment = await db.select().from(comments).where(match).get()
      if (!comment) throw new BoardError(404, 'Comment not found on this card.')
      const rest = comment.reactions.filter((entry) =>
        // One reaction per person: a new emoji moves theirs, replacing the
        // previous one instead of stacking a second reaction on the comment.
        command.on
          ? entry.author !== command.author
          : !(entry.emoji === command.emoji && entry.author === command.author),
      )
      const reactions = command.on
        ? [...rest, { emoji: command.emoji, author: command.author }]
        : rest
      const patch = { commentsRevision: board.revision }
      return commit(
        { kind: 'card.put', card: { ...existing, ...patch } },
        db.update(comments).set({ reactions }).where(match),
        db.update(cards).set(patch).where(cardMatch(existing.id)),
      )
    }
    case 'card.delete': {
      await getCard(command.id)
      return commit(
        { kind: 'card.delete', id: command.id },
        db.delete(cards).where(cardMatch(command.id)),
      )
    }
  }
}
