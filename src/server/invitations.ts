import { env } from 'cloudflare:workers'
import { createServerFn } from '@tanstack/react-start'
import { getRequest, setResponseHeader } from '@tanstack/react-start/server'
import { and, eq, gt, isNull, or, sql } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/d1'
import { z } from 'zod'
import { boardGuests, boards, invitation, member, organization } from '../db/schema'
import { can } from '../domain/permissions'
import { signedIn } from './auth'
import { latestDelivery, mailConfig } from './invitation-mail'

export const boardInbox = createServerFn({ method: 'GET' }).handler(async () => {
  setResponseHeader('Cache-Control', 'private, no-store')
  const account = await signedIn(getRequest(), env)
  if (!account?.user.emailVerified) return []
  return drizzle(env.DB)
    .select({
      id: boardGuests.id,
      title: boards.title,
      organization: organization.name,
      role: boardGuests.role,
      accepted: sql`${boardGuests.userId} is not null`.mapWith(Boolean),
    })
    .from(boardGuests)
    .innerJoin(boards, eq(boards.id, boardGuests.boardId))
    .innerJoin(organization, eq(organization.id, boards.organizationId))
    .where(
      and(
        eq(boardGuests.email, account.user.email.toLowerCase()),
        or(
          eq(boardGuests.userId, account.user.id),
          and(isNull(boardGuests.userId), gt(boardGuests.expiresAt, Date.now())),
        ),
      ),
    )
    .orderBy(boardGuests.userId, boards.title)
})

// Organization settings can target an inactive team. Recheck that team's
// membership before revealing delivery state, even for a direct server call.
export const organizationMail = createServerFn({ method: 'GET' })
  .validator((value: string) => z.string().min(1).max(128).parse(value))
  .handler(async ({ data }) => {
    setResponseHeader('Cache-Control', 'private, no-store')
    const account = await signedIn(getRequest(), env)
    if (!account) return null
    const db = drizzle(env.DB)
    const actor = await db
      .select({ role: member.role })
      .from(member)
      .where(and(eq(member.userId, account.user.id), eq(member.organizationId, data)))
      .get()
    if (!can(actor?.role, 'invitation.create')) return null
    const enabled = !!mailConfig(env, 'organization')
    if (!enabled) return { enabled, deliveries: [] }
    const deliveries = await db
      .select({
        id: invitation.id,
        status: latestDelivery('organization'),
      })
      .from(invitation)
      .where(
        and(
          eq(invitation.organizationId, data),
          eq(invitation.status, 'pending'),
          gt(invitation.expiresAt, new Date()),
          or(eq(invitation.role, 'member'), eq(invitation.role, 'admin')),
        ),
      )
    return { enabled, deliveries }
  })
