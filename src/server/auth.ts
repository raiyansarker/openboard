import { betterAuth } from 'better-auth'
import { drizzleAdapter } from 'better-auth/adapters/drizzle'
import { organization } from 'better-auth/plugins'
import { eq } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/d1'
import * as authSchema from '../db/auth-schema'
import { json } from './uploads'

/**
 * Sign-in is OAuth only, through GitHub or Google. There is no email or
 * password provider, so no address ever needs verification. Credentials live
 * in `.dev.vars` locally and as Worker secrets in production. A provider is
 * active only when both of its variables are set, so one provider can be
 * connected while the other waits; the secret is always required.
 */
const secretName = 'BETTER_AUTH_SECRET'

type AuthEnv = {
  DB: D1Database
  BETTER_AUTH_SECRET?: string
  BETTER_AUTH_URL?: string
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
    plugins: [
      organization({
        requireEmailVerificationOnInvitation: true,
        disableOrganizationDeletion: true,
        organizationHooks: {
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
async function readAccess(request: Request, env: AuthEnv) {
  if (!request.headers.has('cookie') || missingVars(env).length) return 'guest'
  const session = await instance(env).api.getSession({ headers: request.headers })
  if (!session) return 'guest'
  const { member } = authSchema
  const memberships = await drizzle(env.DB)
    .select({ organizationId: member.organizationId, memberId: member.id, role: member.role })
    .from(member)
    .where(eq(member.userId, session.user.id))
    .orderBy(member.createdAt, member.id)
  const membership =
    memberships.find((m) => m.organizationId === session.session.activeOrganizationId) ??
    memberships[0]
  return membership
    ? {
        ...membership,
        sessionId: session.session.id,
        userId: session.user.id,
        name: session.user.name,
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
