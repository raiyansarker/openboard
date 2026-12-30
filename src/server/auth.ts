import { waitUntil } from 'cloudflare:workers'
import { betterAuth } from 'better-auth'
import { drizzleAdapter } from 'better-auth/adapters/drizzle'
import { APIError, createAuthMiddleware, getSessionFromCtx } from 'better-auth/api'
import { organization } from 'better-auth/plugins'
import { eq } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/d1'
import * as authSchema from '../db/auth-schema'
import { can, organizationAccess } from '../domain/permissions'
import { type MailEnv, queueInvitation } from './invitation-mail'
import { activeMembershipId } from './membership'
import { json } from './uploads'

/**
 * Sign-in is OAuth only, through GitHub or Google. There is no email or
 * password provider. Invitations require a provider-verified email. Credentials live
 * in `.dev.vars` locally and as Worker secrets in production. A provider is
 * active only when both of its variables are set, so one provider can be
 * connected while the other waits; the secret is always required.
 */
const secretName = 'BETTER_AUTH_SECRET'

type AuthEnv = MailEnv & {
  BETTER_AUTH_SECRET?: string
  GITHUB_CLIENT_ID?: string
  GITHUB_CLIENT_SECRET?: string
  GOOGLE_CLIENT_ID?: string
  GOOGLE_CLIENT_SECRET?: string
}

type SocialProviders = NonNullable<Parameters<typeof betterAuth>[0]['socialProviders']>

function socialProviders(env: AuthEnv): SocialProviders {
  const github =
    env.GITHUB_CLIENT_ID && env.GITHUB_CLIENT_SECRET
      ? {
          clientId: env.GITHUB_CLIENT_ID,
          clientSecret: env.GITHUB_CLIENT_SECRET,
        }
      : undefined
  const google =
    env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET
      ? {
          clientId: env.GOOGLE_CLIENT_ID,
          clientSecret: env.GOOGLE_CLIENT_SECRET,
        }
      : undefined
  return { github, google }
}

export function signInProviders(env: AuthEnv) {
  const providers = socialProviders(env)
  return (['google', 'github'] as const).filter((key) => env.BETTER_AUTH_SECRET && providers[key])
}

/** Names the variables a sign-in attempt is still waiting for. */
function missingVars(env: AuthEnv): string[] {
  const missing: string[] = []
  if (!env.BETTER_AUTH_SECRET) missing.push(secretName)
  const { github, google } = socialProviders(env)
  if (!github && !google)
    missing.push('GITHUB_CLIENT_ID and GITHUB_CLIENT_SECRET, or the two GOOGLE_* variables')
  return missing
}

function createAuth(env: AuthEnv) {
  return betterAuth({
    secret: env.BETTER_AUTH_SECRET,
    // Inferred from the incoming request unless an absolute origin is set.
    baseURL: env.BETTER_AUTH_URL,
    database: drizzleAdapter(drizzle(env.DB), { provider: 'sqlite', schema: authSchema }),
    socialProviders: socialProviders(env),
    emailAndPassword: { enabled: false },
    hooks: {
      // Better Auth handles resends before its beforeCreateInvitation hook.
      // Apply the same account and role policy to both entry points.
      before: createAuthMiddleware(async (ctx) => {
        const invite = ctx.path === '/organization/invite-member'
        const update = ctx.path === '/organization/update-member-role'
        const remove = ctx.path === '/organization/remove-member'
        if (!invite && !update && !remove) return
        const session = await getSessionFromCtx(ctx)
        if (!session) return // The endpoint requires a session.
        if (invite) {
          if (!session.user.emailVerified)
            throw new APIError('FORBIDDEN', {
              message: 'Verify your email before inviting people.',
            })
          if (ctx.body.role !== 'admin' && ctx.body.role !== 'member')
            throw new APIError('FORBIDDEN', {
              message: 'Invite a member or admin. Promote owners from Members.',
            })
          return
        }
        if (update && !['owner', 'admin', 'member'].includes(ctx.body.role))
          throw new APIError('BAD_REQUEST', { message: 'Choose one organization role.' })
        const target = update ? ctx.body.memberId : ctx.body.memberIdOrEmail
        if (typeof target !== 'string') return
        const self =
          target.toLowerCase() === session.user.email.toLowerCase() ||
          (await env.DB.prepare('SELECT 1 FROM member WHERE id=? AND user_id=?')
            .bind(target, session.user.id)
            .first())
        if (self)
          throw new APIError('FORBIDDEN', {
            message: 'Use Leave to leave your organization. Another manager must change your role.',
          })
      }),
    },
    plugins: [
      organization({
        ...organizationAccess,
        requireEmailVerificationOnInvitation: true,
        disableOrganizationDeletion: true,
        async sendInvitationEmail({ id, email, role, inviter, organization, invitation }) {
          if (role !== 'admin' && role !== 'member') return
          await queueInvitation(
            env,
            {
              kind: 'organization',
              id,
              email,
              role,
              senderId: inviter.user.id,
              inviterName: inviter.user.name,
              organizationName: organization.name,
              expiresAt: invitation.expiresAt,
            },
            waitUntil,
          )
        },
        organizationHooks: {
          async beforeAcceptInvitation({ invitation }) {
            if (invitation.role !== 'member' && invitation.role !== 'admin')
              throw new APIError('FORBIDDEN', {
                message: 'Ask for a new member or admin invitation.',
              })
            const inviter = await env.DB.prepare(
              'SELECT role FROM member WHERE organization_id=? AND user_id=?',
            )
              .bind(invitation.organizationId, invitation.inviterId)
              .first<{ role: string }>()
            if (!can(inviter?.role, 'invitation.create'))
              throw new APIError('FORBIDDEN', {
                message: 'Ask a current manager for a new invitation.',
              })
          },
          async afterCreateOrganization({ organization }) {
            // A local seed can precede the first sign-in. Only claim the known demo.
            await env.DB.prepare(
              "UPDATE boards SET organization_id=? WHERE id='24a74107-eb8d-48ad-b387-ddd0acd76c0a' AND organization_id IS NULL AND (SELECT count(*) FROM organization)=1",
            )
              .bind(organization.id)
              .run()
          },
        },
      }),
    ],
  })
}

const instances = new WeakMap<AuthEnv, ReturnType<typeof createAuth>>()

/** Serves every request under /api/auth/, before the router sees it. */
export function authHandler(request: Request, env: AuthEnv): Promise<Response> {
  const missing = missingVars(env)
  if (missing.length) {
    return Promise.resolve(
      json({ error: `Sign-in is not configured. Missing ${missing.join(', ')}.` }, 503),
    )
  }
  return instance(env).handler(request)
}

function instance(env: AuthEnv) {
  let auth = instances.get(env)
  if (!auth) {
    auth = createAuth(env)
    instances.set(env, auth)
  }
  return auth
}

// A session authenticates the person. Only a current membership grants workspace access.
// Check membership even when the session has an active organization, which can go stale.
export async function signedIn(request: Request, env: AuthEnv) {
  if (!request.headers.has('cookie') || missingVars(env).length) return null
  return instance(env).api.getSession({ headers: request.headers })
}

async function readAccess(request: Request, env: AuthEnv) {
  const session = await signedIn(request, env)
  if (!session) return 'guest'
  const { member, organization } = authSchema
  const active = session.session.activeOrganizationId
  // Match the board room's fallback, fetching only the selected team's thumbnail.
  const membership = await drizzle(env.DB)
    .select({
      organizationId: member.organizationId,
      memberId: member.id,
      role: member.role,
      organizationName: organization.name,
      logo: organization.logo,
    })
    .from(member)
    .innerJoin(organization, eq(organization.id, member.organizationId))
    .where(eq(member.id, activeMembershipId(session.user.id, active ?? null)))
    .get()
  return membership && can(membership.role, 'board.read')
    ? {
        ...membership,
        sessionId: session.session.id,
        userId: session.user.id,
        name: session.user.name,
        image: session.user.image,
        email: session.user.email,
        emailVerified: session.user.emailVerified,
      }
    : 'onboarding'
}

// SSR can run the route guard and a board loader in the same request.
const accessByRequest = new WeakMap<Request, ReturnType<typeof readAccess>>()
export function workspaceAccess(request: Request, env: AuthEnv) {
  let access = accessByRequest.get(request)
  if (!access) {
    access = readAccess(request, env)
    accessByRequest.set(request, access)
  }
  return access
}
