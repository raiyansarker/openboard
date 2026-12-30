import { and, desc, eq, inArray, isNull, lt, ne, notInArray, type SQL } from 'drizzle-orm'
import type { BatchItem } from 'drizzle-orm/batch'
import type { Command } from '../domain/commands'
import type { Board, BoardEvent, BoardList, Card, Change, Participant } from '../domain/model'
import { between } from '../domain/order'
import { ownsComment } from '../domain/permissions'
import { prepareNotices, type Activity, type Notice } from './notifications'
import {
  mentionIds,
  type PhotoUpload,
  photosIn,
  plainText,
  type RichDocument,
} from '../domain/rich-text'
import { checkedDocument } from './mentions'
import { type Database, findBoard } from './boards'
import {
  boardCovers,
  boards,
  cards,
  comments,
  lists,
  member,
  notifications,
  photos,
} from './schema'

export class BoardError extends Error {
  constructor(
    readonly status: 400 | 403 | 404 | 409,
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
  actor: Participant,
  files: PhotoUpload[] = [],
  mail: Notice[] = [],
  recipientsInApp: string[] = [],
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

  async function checkAssignee(id: string | null | undefined) {
    if (!id) return
    const assigned = await db
      .select({ id: member.id })
      .from(member)
      .innerJoin(boards, eq(boards.organizationId, member.organizationId))
      .where(and(eq(member.id, id), eq(boards.id, boardId)))
      .get()
    if (!assigned)
      throw new BoardError(409, 'This person is no longer available. Choose another assignee.')
  }

  // Record affected recipients before a cascade removes the references.
  // The room only signals them once the mutation has committed.
  async function affectedInboxes(filter?: SQL) {
    const rows = await db
      .selectDistinct({ id: notifications.recipientId })
      .from(notifications)
      .where(and(eq(notifications.boardId, boardId), filter))
    recipientsInApp.push(...rows.map((row) => row.id))
  }

  const events: Activity[] = []
  function assignment(next: string | null, previous: string | null, cardId?: string) {
    if (next && next !== previous)
      events.push({ kind: cardId ? 'card' : 'board', cardId, recipients: [next] })
  }

  async function commit(change: Change, ...writes: BatchItem<'sqlite'>[]): Promise<BoardEvent> {
    const bump = db
      .update(boards)
      .set({
        revision: board.revision,
        updatedAt: board.updatedAt,
        title: board.title,
        publicId: board.publicId,
        assigneeId: board.assigneeId,
        pattern: board.pattern,
        tone: board.tone,
        cover: board.cover,
      })
      .where(eq(boards.id, boardId))
    // D1 batches are transactional. A failed write must never consume a revision.
    const pending = await prepareNotices(db, boardId, actor, events)
    await db.batch([bump, ...writes, ...pending.writes])
    mail.push(...pending.mail)
    recipientsInApp.push(...pending.recipientsInApp)
    return { type: 'change', board, change }
  }

  // A document can keep its own images or attach new uploads. Never let
  // an ID from another card or a comment stand in for an uploaded file.
  async function photoWrites(
    cardId: string,
    commentId: string | null,
    document: RichDocument | null,
    coverId?: string | null,
  ): Promise<BatchItem<'sqlite'>[]> {
    const ids = photosIn(document).map(({ attrs }) => attrs.id)
    if (coverId && files.some((file) => file.id === coverId)) ids.push(coverId)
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
      // Card covers and description images share storage. Always keep a
      // retained cover, including when the description becomes plain text.
      if (coverId && !ids.includes(coverId)) ids.push(coverId)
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
    case 'board.assign': {
      await checkAssignee(command.assigneeId)
      assignment(command.assigneeId, board.assigneeId)
      board.assigneeId = command.assigneeId
      return commit({ kind: 'board.update' })
    }
    case 'board.rename': {
      await affectedInboxes()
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
    case 'board.publish': {
      board.publicId = command.enabled ? (board.publicId ?? crypto.randomUUID()) : null
      return commit({ kind: 'board.update' })
    }
    case 'board.delete': {
      await affectedInboxes()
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
      await affectedInboxes(
        inArray(
          notifications.cardId,
          db
            .select({ id: cards.id })
            .from(cards)
            .where(and(...cardScope(command.id))),
        ),
      )
      return commit(
        { kind: 'list.delete', id: command.id },
        db.delete(lists).where(listMatch(command.id)),
      )
    }
    case 'card.create': {
      await getList(command.listId)
      await checkAssignee(command.assigneeId)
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
        assigneeId: command.assigneeId ?? null,
        completed: false,
        photoCover: file?.id ?? null,
      }
      assignment(card.assigneeId, null, card.id)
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
      const { description: input, ...fields } = command.fields
      const description =
        typeof input === 'object' ? await checkedDocument(db, boardId, input) : input
      if (fields.assigneeId !== existing.assigneeId) await checkAssignee(fields.assigneeId)
      // Completing a card sinks it below the open work in its list; reopening
      // brings it back to the top. Only an actual toggle repositions, so
      // saving an already-completed card never shuffles the column.
      const completedChanged =
        fields.completed !== undefined && fields.completed !== existing.completed
      const beforeId = !completedChanged
        ? null
        : fields.completed
          ? null
          : ((
              await db
                .select({ id: cards.id })
                .from(cards)
                .where(and(...cardScope(existing.listId), ne(cards.id, existing.id)))
                .orderBy(cards.position)
                .limit(1)
                .get()
            )?.id ?? null)
      const position = completedChanged
        ? await positionFor(db, cards, cardScope(existing.listId), beforeId, command.id)
        : null
      const patch = {
        ...fields,
        ...(description === undefined
          ? {}
          : typeof description === 'string'
            ? { description, descriptionDoc: null }
            : { description: plainText(description), descriptionDoc: description }),
        version: existing.version + 1,
        ...(position ? { position } : {}),
      }
      const card = { ...existing, ...patch }
      if (card.title !== existing.title) await affectedInboxes(eq(notifications.cardId, card.id))
      assignment(card.assigneeId, existing.assigneeId, card.id)
      if (description && typeof description !== 'string') {
        const known = new Set(existing.descriptionDoc ? mentionIds(existing.descriptionDoc) : [])
        events.push({
          kind: 'description',
          cardId: card.id,
          recipients: mentionIds(description).filter((id) => !known.has(id)),
        })
      }
      const coverChanged = card.photoCover !== existing.photoCover
      if (coverChanged && card.photoCover && !files.some((file) => file.id === card.photoCover))
        throw new BoardError(400, 'Attach the new cover photo before saving.')
      const attachments =
        description !== undefined || coverChanged || files.length
          ? await photoWrites(command.id, null, card.descriptionDoc, card.photoCover)
          : []
      return commit(
        { kind: 'card.put', card },
        db.update(cards).set(patch).where(cardMatch(command.id)),
        ...attachments,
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
      const patch = {
        commentCount: Math.max(0, existing.commentCount + (creating ? 1 : -1)),
        commentsRevision: board.revision,
      }
      let write: BatchItem<'sqlite'>
      let relatedWrites: BatchItem<'sqlite'>[] = []
      if (creating) {
        const commentId = crypto.randomUUID()
        relatedWrites = await photoWrites(existing.id, commentId, command.body)
        const body = await checkedDocument(db, boardId, command.body)
        events.push({
          kind: parentId ? 'reply' : 'comment',
          cardId: existing.id,
          commentId,
          recipients: mentionIds(body),
        })
        write = db.insert(comments).values({
          id: commentId,
          cardId: existing.id,
          author: command.author ?? actor.name,
          memberId: actor.id,
          body,
          createdAt: board.updatedAt,
          revision: board.revision,
          parentId,
        })
      } else {
        const match = and(eq(comments.id, command.id), eq(comments.cardId, existing.id))
        const comment = await db
          .select({ memberId: comments.memberId })
          .from(comments)
          .where(match)
          .get()
        if (!comment) throw new BoardError(404, 'Comment not found on this card.')
        if (!ownsComment(actor.id, comment.memberId)) {
          throw new BoardError(403, 'You can only delete your own comments.')
        }
        await affectedInboxes(eq(notifications.commentId, command.id))
        write = db.delete(comments).where(and(match, eq(comments.memberId, actor.id)))
        relatedWrites = [
          db
            .update(comments)
            .set({ parentId: null })
            .where(and(eq(comments.cardId, existing.id), eq(comments.parentId, command.id))),
        ]
      }
      // Keep the discussion cursor separate from the card editor's content version.
      return commit(
        { kind: 'card.put', card: { ...existing, ...patch } },
        write,
        db.update(cards).set(patch).where(cardMatch(existing.id)),
        ...relatedWrites,
      )
    }
    case 'comment.react': {
      const existing = await getCard(command.cardId)
      const match = and(eq(comments.id, command.id), eq(comments.cardId, existing.id))
      const comment = await db.select().from(comments).where(match).get()
      if (!comment) throw new BoardError(404, 'Comment not found on this card.')
      // A name can change or be shared by two people. Only the signed-in
      // membership can replace its reaction, including from a second device.
      const reactions = comment.reactions.filter(
        (entry) => entry.memberId !== actor.id || (!command.on && entry.emoji !== command.emoji),
      )
      if (command.on)
        reactions.push({ emoji: command.emoji, author: actor.name, memberId: actor.id })
      const patch = { commentsRevision: board.revision }
      return commit(
        { kind: 'card.put', card: { ...existing, ...patch } },
        db.update(comments).set({ reactions }).where(match),
        db.update(cards).set(patch).where(cardMatch(existing.id)),
      )
    }
    case 'card.delete': {
      await getCard(command.id)
      await affectedInboxes(eq(notifications.cardId, command.id))
      return commit(
        { kind: 'card.delete', id: command.id },
        db.delete(cards).where(cardMatch(command.id)),
      )
    }
  }
}
