import { env } from 'cloudflare:workers'
import { redirect } from '@tanstack/react-router'
import { createServerFn } from '@tanstack/react-start'
import { getRequest } from '@tanstack/react-start/server'
import { and, count, desc, eq, isNotNull, isNull } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/d1'
import { z } from 'zod'
import { directory, loadBoard } from '../db/boards'
import { cards, lists, member, organization, boards as table, user } from '../db/schema'
import { id } from '../domain/commands'
import { boardName } from '../domain/model'
import { can } from '../domain/permissions'
import { signInProviders, workspaceAccess } from './auth'

export const loginOptions = createServerFn({ method: 'GET' }).handler(() => signInProviders(env))

export const accessState = createServerFn({ method: 'GET' }).handler(async () => {
  const access = await workspaceAccess(getRequest(), env)
  return typeof access === 'string'
    ? { state: access, organizationId: null, viewer: null, navigation: null }
    : {
        state: 'member',
        navigation: {
          account: { name: access.name, image: access.image, email: access.email },
          organization: { name: access.organizationName, logo: access.logo },
        },
        organizationId: access.organizationId,
        viewer: { id: access.memberId, name: boardName(access.name), role: access.role },
      }
})

async function requireMembership() {
  const access = await workspaceAccess(getRequest(), env)
  if (typeof access === 'string')
    throw redirect({ to: access === 'guest' ? '/login' : '/onboarding' })
  return access
}

// One membership-scoped query for the directory. Count boards and people
// independently so a team with three boards and five members never shows 15.
export const organizationDirectory = createServerFn({ method: 'GET' }).handler(async () => {
  const access = await requireMembership()
  const db = drizzle(env.DB)
  return db
    .select({
      id: organization.id,
      name: organization.name,
      slug: organization.slug,
      logo: organization.logo,
      role: member.role,
      members: db.$count(member, eq(member.organizationId, organization.id)),
      boards: db.$count(table, eq(table.organizationId, organization.id)),
    })
    .from(member)
    .innerJoin(organization, eq(member.organizationId, organization.id))
    .where(eq(member.userId, access.userId))
    .orderBy(desc(eq(organization.id, access.organizationId)), organization.name, organization.id)
})

export const boardDirectory = createServerFn({ method: 'GET' }).handler(async () => {
  const { organizationId } = await requireMembership()
  const db = drizzle(env.DB)
  const [boards, rows] = await Promise.all([
    directory(db, organizationId),
    db
      .select({
        boardId: lists.boardId,
        id: lists.id,
        title: lists.title,
        color: lists.color,
        total: count(cards.id),
      })
      .from(lists)
      .innerJoin(table, and(eq(table.id, lists.boardId), eq(table.organizationId, organizationId)))
      .leftJoin(cards, and(eq(cards.boardId, lists.boardId), eq(cards.listId, lists.id)))
      .groupBy(lists.id)
      .orderBy(lists.boardId, lists.position),
  ])
  const groups = new Map<string, typeof rows>()
  for (const row of rows) {
    const group = groups.get(row.boardId) ?? []
    group.push(row)
    groups.set(row.boardId, group)
  }
  return boards.map((board) => ({ ...board, lists: groups.get(board.id) ?? [] }))
})

// A cross-board list only needs the fields shown in My work. The viewer
// cannot supply a membership or organization ID to this query.
export const assignedBoards = createServerFn({ method: 'GET' }).handler(async () => {
  const access = await requireMembership()
  return drizzle(env.DB)
    .select({ id: table.id, title: table.title })
    .from(table)
    .where(
      and(eq(table.assigneeId, access.memberId), eq(table.organizationId, access.organizationId)),
    )
    .orderBy(table.title)
})

export const assignedCards = createServerFn({ method: 'GET' }).handler(async () => {
  const access = await requireMembership()
  return drizzle(env.DB)
    .select({
      id: cards.id,
      title: cards.title,
      dueDate: cards.dueDate,
      completed: cards.completed,
      version: cards.version,
      boardId: table.id,
      board: table.title,
      list: lists.title,
      color: lists.color,
    })
    .from(cards)
    .innerJoin(table, eq(table.id, cards.boardId))
    .innerJoin(lists, and(eq(lists.id, cards.listId), eq(lists.boardId, cards.boardId)))
    .where(
      and(eq(cards.assigneeId, access.memberId), eq(table.organizationId, access.organizationId)),
    )
    .orderBy(
      isNull(cards.dueDate),
      cards.dueDate,
      table.title,
      lists.position,
      cards.position,
      cards.id,
    )
})

// The Members page loads counts in one query. Only request card titles when
// reviewing a person's work. A missing membership groups former teammates,
// excluding cards which have never had an assignee.
const teamId = z.string().min(1).max(128)
const assignedMember = and(
  eq(member.id, cards.assigneeId),
  eq(member.organizationId, table.organizationId),
)
function teamAssignments(organizationId: string) {
  return and(
    eq(table.organizationId, organizationId),
    eq(cards.completed, false),
    isNotNull(cards.assigneeId),
  )
}

export const assignmentCounts = createServerFn({ method: 'GET' })
  .validator((value: string) => teamId.parse(value))
  .handler(async ({ data }) => {
    const access = await requireMembership()
    if (access.organizationId !== data) return null
    return drizzle(env.DB)
      .select({ id: member.id, total: count() })
      .from(cards)
      .innerJoin(table, eq(table.id, cards.boardId))
      .leftJoin(member, assignedMember)
      .where(teamAssignments(data))
      .groupBy(member.id)
  })

export const openAssignments = createServerFn({ method: 'GET' })
  .validator((value: { organizationId: string; memberId: string | null }) =>
    z.object({ organizationId: teamId, memberId: teamId.nullable() }).parse(value),
  )
  .handler(async ({ data }) => {
    const access = await requireMembership()
    if (access.organizationId !== data.organizationId) return null
    return drizzle(env.DB)
      .select({
        id: cards.id,
        title: cards.title,
        boardId: cards.boardId,
        board: table.title,
        dueDate: cards.dueDate,
      })
      .from(cards)
      .innerJoin(table, eq(table.id, cards.boardId))
      .leftJoin(member, assignedMember)
      .where(
        and(
          teamAssignments(data.organizationId),
          data.memberId ? eq(member.id, data.memberId) : isNull(member.id),
        ),
      )
      .orderBy(isNull(cards.dueDate), cards.dueDate, table.title, cards.title, cards.id)
  })

// Keep contact details out of snapshots, replay history and presence. A tab
// left open across a team switch must never fetch the other team's roster.
// The roster is the one place a teammate's address and role are resolved, for
// the card that opens on their presence avatar.
export const boardRoster = createServerFn({ method: 'GET' })
  .validator((value: string) => id.parse(value))
  .handler(async ({ data }) => {
    const access = await workspaceAccess(getRequest(), env)
    if (typeof access === 'string') return null
    const rows = await drizzle(env.DB)
      .select({
        id: member.id,
        name: user.name,
        role: member.role,
        email: user.email,
        image: user.image,
      })
      .from(table)
      .innerJoin(member, eq(member.organizationId, table.organizationId))
      .innerJoin(user, eq(user.id, member.userId))
      .where(and(eq(table.id, data), eq(table.organizationId, access.organizationId)))
      .orderBy(desc(eq(member.id, access.memberId)), user.name, user.email)
    return rows.length
      ? rows.map((row) => ({
          id: row.id,
          name: boardName(row.name),
          role: row.role,
          email: row.email,
          image: row.image,
        }))
      : null
  })

// Only titles and IDs are available before switching. Board reads and mutations
// still require the active workspace, including uploaded covers.
export const pickerBoards = createServerFn({ method: 'GET' })
  .validator((value: unknown) => {
    if (typeof value !== 'string' || !value || value.length > 128)
      throw new Error('Invalid organization.')
    return value
  })
  .handler(async ({ data }) => {
    const access = await workspaceAccess(getRequest(), env)
    if (typeof access === 'string') throw redirect({ to: '/' })
    const rows = await drizzle(env.DB)
      .select({ id: table.id, title: table.title, role: member.role })
      .from(member)
      .leftJoin(table, eq(table.organizationId, member.organizationId))
      .where(and(eq(member.organizationId, data), eq(member.userId, access.userId)))
      .orderBy(desc(table.updatedAt), table.id)
    // A membership with no boards still produces one row with null board fields.
    if (!can(rows[0]?.role, 'board.read')) return null
    return rows.flatMap(({ id, title }) => (id && title !== null ? [{ id, title }] : []))
  })

export const boardSnapshot = createServerFn({ method: 'GET' })
  .validator((boardId: string) => boardId)
  .handler(async ({ data }) => {
    const { organizationId, userId } = await requireMembership()
    if (!id.safeParse(data).success) return null
    const db = drizzle(env.DB)
    const snapshot = await loadBoard(db, data, organizationId)
    if (snapshot) return snapshot
    // A shared link may point into a different team. Reveal only a team the
    // viewer already belongs to. Opening a link never changes the session.
    const switchTo = await db
      .select({ id: organization.id, name: organization.name, role: member.role })
      .from(table)
      .innerJoin(organization, eq(organization.id, table.organizationId))
      .innerJoin(member, eq(member.organizationId, organization.id))
      .where(and(eq(table.id, data), eq(member.userId, userId)))
      .get()
    if (!switchTo || !can(switchTo.role, 'board.read')) return null
    return { switchTo: { id: switchTo.id, name: switchTo.name } }
  })
