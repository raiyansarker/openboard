import { betterAuth } from 'better-auth'
import { drizzleAdapter } from 'better-auth/adapters/drizzle'
import { organization } from 'better-auth/plugins'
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
    plugins: [organization()],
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
  let auth = instances.get(env)
  if (!auth) {
    auth = createAuth(env)
    instances.set(env, auth)
  }
  return auth.handler(request)
}
