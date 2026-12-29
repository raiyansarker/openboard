import { betterAuth } from 'better-auth'
import { drizzleAdapter } from 'better-auth/adapters/drizzle'
import { organization } from 'better-auth/plugins'
import { drizzle } from 'drizzle-orm/d1'
import * as authSchema from '../db/auth-schema'
import { json } from './uploads'

/**
 * Sign-in is OAuth only, through GitHub or Google. There is no email or
 * password provider, so no address ever needs verification. Add the
 * credentials for a provider to its own `.dev.vars` file or as a Worker
 * secret; every variable below must exist before sign-in works.
 */
const requiredVars = [
  'BETTER_AUTH_SECRET',
  'GITHUB_CLIENT_ID',
  'GITHUB_CLIENT_SECRET',
  'GOOGLE_CLIENT_ID',
  'GOOGLE_CLIENT_SECRET',
] as const

type AuthConfig = {
  DB: D1Database
  BETTER_AUTH_SECRET: string
  BETTER_AUTH_URL?: string
  GITHUB_CLIENT_ID: string
  GITHUB_CLIENT_SECRET: string
  GOOGLE_CLIENT_ID: string
  GOOGLE_CLIENT_SECRET: string
}

type AuthEnv = Pick<AuthConfig, 'DB'> & Partial<Omit<AuthConfig, 'DB'>>

function createAuth(env: AuthConfig) {
  return betterAuth({
    secret: env.BETTER_AUTH_SECRET,
    // Inferred from the incoming request unless an absolute origin is set.
    baseURL: env.BETTER_AUTH_URL,
    database: drizzleAdapter(drizzle(env.DB), { provider: 'sqlite', schema: authSchema }),
    socialProviders: {
      github: {
        clientId: env.GITHUB_CLIENT_ID,
        clientSecret: env.GITHUB_CLIENT_SECRET,
      },
      google: {
        clientId: env.GOOGLE_CLIENT_ID,
        clientSecret: env.GOOGLE_CLIENT_SECRET,
      },
    },
    emailAndPassword: { enabled: false },
    plugins: [organization()],
  })
}

const instances = new WeakMap<AuthEnv, ReturnType<typeof createAuth>>()

/** Serves every request under /api/auth/, before the router sees it. */
export function authHandler(request: Request, env: AuthEnv): Promise<Response> {
  const missing = requiredVars.filter((key) => !env[key])
  if (missing.length) {
    return Promise.resolve(
      json({ error: `Sign-in is not configured. Missing ${missing.join(', ')}.` }, 503),
    )
  }
  let auth = instances.get(env)
  if (!auth) {
    // The guard above proved every variable is set.
    auth = createAuth(env as AuthConfig)
    instances.set(env, auth)
  }
  return auth.handler(request)
}
