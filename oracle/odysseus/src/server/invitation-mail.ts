import { sql } from 'drizzle-orm'
import { APIError, LoopsClient, RateLimitExceededError } from 'loops'
import type { Delivery } from '../domain/guests'

export type MailEnv = {
  DB: D1Database
  BETTER_AUTH_URL?: string
  LOOPS_API_KEY?: string
  LOOPS_DISABLED?: string
  LOOPS_ORGANIZATION_INVITATION_ID?: string
  LOOPS_BOARD_INVITATION_ID?: string
  LOOPS_ACTIVITY_ID?: string
  LOOPS_ACTIVITY_DIGEST_ID?: string
}

type Invitation = {
  id: string
  email: string
  senderId: string
  inviterName: string
  organizationName: string
  expiresAt: Date
} & (
  | { kind: 'organization'; role: 'member' | 'admin' }
  | { kind: 'board'; role: 'viewer' | 'editor'; boardName: string }
)

export function mailConfig(env: MailEnv, kind: Invitation['kind'] | 'activity' | 'digest') {
  if (env.LOOPS_DISABLED === 'true') return
  const apiKey = env.LOOPS_API_KEY?.trim()
  const transactionalId = (
    kind === 'digest'
      ? env.LOOPS_ACTIVITY_DIGEST_ID
      : kind === 'activity'
        ? env.LOOPS_ACTIVITY_ID
        : kind === 'board'
          ? env.LOOPS_BOARD_INVITATION_ID
          : env.LOOPS_ORGANIZATION_INVITATION_ID
  )?.trim()
  // Never use the Host header or a caller-supplied URL in an email.
  const url = URL.parse(env.BETTER_AUTH_URL ?? '')
  if (!apiKey || !transactionalId || !url || url.username || url.password) return
  if (
    url.protocol !== 'https:' &&
    !(url.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname))
  )
    return
  return { apiKey, transactionalId, origin: url.origin }
}

type MailConfig = NonNullable<ReturnType<typeof mailConfig>>

// Single-table projections can strip a column's table name. Keep the outer
// reference qualified so it never resolves to invitation_mail.id instead.
export function latestDelivery(kind: Invitation['kind']) {
  const reference = kind === 'board' ? sql`board_guests.id` : sql`invitation.id`
  const now = Date.now()
  return sql<Delivery | null>`(
    select case when status='queued' and queued_at < ${now - 35000} then 'unknown' else status end
    from invitation_mail where invitation_id=${reference} and queued_at > ${now - 86400000}
    order by queued_at desc limit 1
  )`
}

// Keep user-controlled display names out of headers and break auto-linked domains.
export function display(value: string, fallback: string) {
  return value.replace(/\s+/g, ' ').trim().slice(0, 100).replaceAll('.', '.\u200b') || fallback
}

export function invitationVariables(invite: Invitation, origin: string) {
  const path = invite.kind === 'board' ? '/shared/' : '/invitations/'
  const common = {
    inviterName: display(invite.inviterName, 'A teammate'),
    organizationName: display(invite.organizationName, 'your team'),
    // Footer links need a real destination, so pin them to the deployment origin.
    appUrl: origin,
    role: invite.role,
    expiresAt:
      invite.expiresAt.toLocaleString('en-US', {
        dateStyle: 'medium',
        timeStyle: 'short',
        timeZone: 'UTC',
      }) + ' UTC',
    invitationUrl: new URL(path + encodeURIComponent(invite.id), origin).href,
  }
  return invite.kind === 'board'
    ? { ...common, boardName: display(invite.boardName, 'a board') }
    : common
}

async function deliver(config: MailConfig, invite: Invitation, attempt: string) {
  const loops = new LoopsClient(config.apiKey)
  const payload = {
    email: invite.email,
    transactionalId: config.transactionalId,
    addToAudience: false,
    headers: { 'Idempotency-Key': attempt },
    dataVariables: invitationVariables(invite, config.origin),
  }
  for (let retry = 0; ; retry++) {
    try {
      const result = await loops.sendTransactionalEmail(payload)
      return result.success
    } catch (error) {
      if (error instanceof APIError && error.statusCode === 409) return true
      const transient =
        error instanceof RateLimitExceededError ||
        (error instanceof APIError && error.statusCode >= 500) ||
        error instanceof TypeError
      if (!transient || retry >= 2) {
        // Provider errors can contain recipient data or full request bodies.
        console.error(
          'Invitation delivery failed',
          invite.kind,
          error instanceof APIError ? error.statusCode : 'unavailable',
        )
        return false
      }
      await new Promise((resolve) => setTimeout(resolve, 1000 * 2 ** retry))
    }
  }
}

// Reserve one delivery atomically across isolates. Recreating or resending an
// invitation cannot bypass the sender budget or the per-recipient cooldown.
async function reserve(db: D1Database, invite: Invitation, attempt: string) {
  const now = Date.now()
  const recipient = await crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(invite.email.toLowerCase()),
  )
  const hash = btoa(String.fromCharCode(...new Uint8Array(recipient)))
  const [, result] = await db.batch([
    db.prepare('DELETE FROM invitation_mail WHERE queued_at < ?').bind(now - 86400000),
    db
      .prepare(`INSERT INTO invitation_mail(id,invitation_id,sender_id,recipient_hash,queued_at,status)
        SELECT ?1,?2,?3,?4,?5,'queued'
        WHERE NOT EXISTS (SELECT 1 FROM invitation_mail WHERE recipient_hash=?4 AND queued_at > ?5-60000)
        AND (SELECT count(*) FROM invitation_mail WHERE recipient_hash=?4) < 10
        AND (SELECT count(*) FROM invitation_mail WHERE sender_id=?3 AND queued_at > ?5-3600000) < 50`)
      .bind(attempt, invite.id, invite.senderId, hash, now),
  ])
  return result?.meta.changes === 1
}

export async function queueInvitation(
  env: MailEnv,
  invite: Invitation,
  waitUntil: (task: Promise<void>) => void,
) {
  const config = mailConfig(env, invite.kind)
  if (!config) return 'disabled'
  const attempt = crypto.randomUUID()
  try {
    if (!(await reserve(env.DB, invite, attempt))) return 'limited'
    waitUntil(
      deliver(config, invite, attempt)
        .then(async (sent) => {
          await env.DB.prepare('UPDATE invitation_mail SET status=? WHERE id=?')
            .bind(sent ? 'sent' : 'failed', attempt)
            .run()
        })
        .catch(() => console.error('Could not finish invitation delivery', invite.kind)),
    )
    return 'queued'
  } catch {
    // A valid invitation remains usable through the inbox and copied link.
    console.error('Could not queue invitation', invite.kind)
    return 'failed'
  }
}
