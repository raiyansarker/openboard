import { env, waitUntil } from 'cloudflare:workers'
import { and, eq, exists, gt, isNull, isNotNull, lte, notExists, or, sql } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/d1'
import { boardGuests as guests, boards, member, session, user } from '../db/schema'
import { id } from '../domain/commands'
import { canEditAsGuest, guestChange, guestRequest } from '../domain/guests'
import { can } from '../domain/permissions'
import { parseJson } from './api'
import { signedIn } from './auth'
import { latestDelivery, mailConfig, queueInvitation } from './invitation-mail'
import { activeMembershipId } from './membership'
import { currentWorkspace } from './scope'
import { json } from './uploads'

const lifetime = 48 * 60 * 60 * 1000
const missing = () => json({ error: 'This invitation is no longer available.' }, 404)

export async function manageGuests(request: Request, boardId: string) {
  const access = await currentWorkspace()
  const db = drizzle(env.DB)
  const board =
    id.safeParse(boardId).success &&
    (await db
      .select({ title: boards.title })
      .from(boards)
      .where(and(eq(boards.id, boardId), eq(boards.organizationId, access.organizationId)))
      .get())
  if (!board) return json({ error: 'Board not found.' }, 404)
  if (!can(access.role, 'board.guests'))
    return json({ error: 'Only managers can manage guests.' }, 403)
  const input = request.method === 'GET' ? null : await parseJson(request, guestChange, 2048)
  if (input instanceof Response) return input
  // A request can outlive a team switch or demotion while its body uploads.
  // Require the same session, active membership and role in the write itself.
  const manager = exists(
    db
      .select({ id: member.id })
      .from(session)
      .innerJoin(
        member,
        eq(member.id, activeMembershipId(session.userId, session.activeOrganizationId)),
      )
      .innerJoin(boards, eq(boards.organizationId, member.organizationId))
      .where(
        and(
          eq(session.id, access.sessionId),
          gt(session.expiresAt, new Date()),
          eq(boards.id, boardId),
          eq(member.id, access.memberId),
          eq(member.role, access.role),
        ),
      ),
  )
  const scope = and(eq(guests.boardId, boardId), manager)
  const now = Date.now()
  const current = or(isNotNull(guests.userId), gt(guests.expiresAt, now))
  const mailEnabled = !!mailConfig(env, 'board')
  if (!input) {
    const rows = await db
      .select({
        id: guests.id,
        email: guests.email,
        role: guests.role,
        expiresAt: guests.expiresAt,
        accepted: sql`${guests.userId} is not null`.mapWith(Boolean),
        delivery: latestDelivery('board'),
      })
      .from(guests)
      .where(and(scope, current))
      .orderBy(guests.email)
    return json({ guests: rows, mailEnabled })
  }
  if (input.type === 'revoke' || input.type === 'role') {
    const match = and(scope, eq(guests.id, input.id), current)
    const result =
      input.type === 'revoke'
        ? await db.delete(guests).where(match)
        : await db.update(guests).set({ role: input.role }).where(match)
    return result.meta.changes ? json({ ok: true }) : missing()
  }
  if (!access.emailVerified)
    return json({ error: 'Verify your email before inviting people.' }, 403)
  const expiresAt = now + lifetime
  let invite
  if (input.type === 'invite') {
    const existing = db
      .select({ id: member.id })
      .from(member)
      .innerJoin(user, eq(member.userId, user.id))
      .where(
        and(
          eq(member.organizationId, access.organizationId),
          eq(sql`lower(${user.email})`, input.email),
        ),
      )
    // An expired link must never become valid again, even for the same email.
    const values = {
      id: crypto.randomUUID(),
      boardId,
      email: input.email,
      role: input.role,
      inviterId: access.userId,
      expiresAt,
    }
    // Checking for membership in this statement also closes the race with
    // the trigger that removes guest access when someone joins the team.
    invite = await db
      .insert(guests)
      .select(
        db
          .select({
            id: sql`${values.id}`.as('id'),
            boardId: boards.id,
            email: sql`${values.email}`.as('email'),
            role: sql`${values.role}`.as('role'),
            inviterId: sql`${values.inviterId}`.as('inviter_id'),
            userId: sql`null`.as('user_id'),
            expiresAt: sql`${expiresAt}`.as('expires_at'),
          })
          .from(boards)
          .where(and(eq(boards.id, boardId), manager, notExists(existing))),
      )
      .onConflictDoUpdate({
        target: [guests.boardId, guests.email],
        set: values,
        setWhere: and(isNull(guests.userId), lte(guests.expiresAt, now)),
      })
      .returning()
      .get()
    if (!invite)
      return json(
        {
          error:
            'This person is already a member or guest, or your access changed. Refresh the guest list.',
        },
        409,
      )
  } else {
    if (!mailEnabled)
      return json({ error: 'Email is unavailable. Copy the invitation link instead.' }, 503)
    invite = await db
      .update(guests)
      .set({ expiresAt, inviterId: access.userId })
      .where(and(scope, eq(guests.id, input.id), isNull(guests.userId), gt(guests.expiresAt, now)))
      .returning()
      .get()
    if (!invite) return missing()
  }
  const mail = await queueInvitation(
    env,
    {
      kind: 'board',
      id: invite.id,
      email: invite.email,
      role: invite.role,
      senderId: access.userId,
      inviterName: access.name,
      organizationName: access.organizationName,
      boardName: board.title,
      expiresAt: new Date(expiresAt),
    },
    waitUntil,
  )
  return json({ id: invite.id, mail }, input.type === 'invite' ? 201 : 200)
}

// This route deliberately accepts a signed-in account without a workspace.
// Only the recipient can respond. An edit requires a previously accepted grant.
export async function respondToBoard(request: Request, key: string) {
  const account = await signedIn(request, env)
  if (!account) return json({ error: 'Sign in to continue.' }, 401)
  if (!account.user.emailVerified) return json({ error: 'Use a verified email address.' }, 403)
  if (!id.safeParse(key).success) return missing()
  const input = await parseJson(request, guestRequest)
  if (input instanceof Response) return input
  const db = drizzle(env.DB)
  const recipient = and(eq(guests.id, key), eq(guests.email, account.user.email.toLowerCase()))
  if (input.type === 'edit') {
    const grant = await db
      .select({ boardId: guests.boardId, role: guests.role })
      .from(guests)
      .where(and(recipient, eq(guests.userId, account.user.id)))
      .get()
    if (!grant) return missing()
    if (!canEditAsGuest(grant.role, input.command))
      return json({ error: 'Action not permitted.' }, 403)
    const result = await env.BOARD_ROOMS.getByName(grant.boardId).apply(
      grant.boardId,
      account.session.id,
      input.command,
      [],
      key,
    )
    // Events contain private workspace fields and must only reach room members.
    return 'error' in result ? json({ error: result.error }, result.status) : json({ ok: true })
  }
  const pending = and(recipient, isNull(guests.userId), gt(guests.expiresAt, Date.now()))
  const result =
    input.type === 'decline'
      ? await db.delete(guests).where(pending)
      : await db
          .update(guests)
          .set({ userId: account.user.id })
          .where(and(pending, eq(guests.role, input.role)))
  return result.meta.changes ? json({ ok: true }) : missing()
}
