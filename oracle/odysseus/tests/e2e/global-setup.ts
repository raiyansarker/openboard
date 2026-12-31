import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { request } from '@playwright/test'

import { state } from './fixtures'

const api = process.env.E2E_API_URL ?? 'http://localhost:8000'
// Playwright transforms this file, so import.meta.url does not point at the
// repository. The suite runs from the odysseus folder, and the API is beside it.
const agamemnon = process.env.E2E_AGAMEMNON ?? join(process.cwd(), '../agamemnon')

// Playwright may run with a PATH that does not include Go's, so name the usual
// install locations instead of trusting the lookup.
function goBinary() {
  if (process.env.E2E_GO) return process.env.E2E_GO
  for (const candidate of ['/opt/homebrew/bin/go', '/usr/local/go/bin/go', '/usr/bin/go']) {
    if (existsSync(candidate)) return candidate
  }
  return 'go'
}

// Everyone the specs sign in as. The seed command creates these accounts, and
// each one needs its own session file, because the suite acts as several people
// at the same time instead of switching between them.
const actors = [
  'boardonly',
  'contributor',
  'departing',
  'directory',
  'expired-guest',
  'first',
  'invited',
  'joiner',
  'late',
  'links',
  'member',
  'outside',
  'peer',
  'pending',
  'policyAdmin',
  'policyMember',
  'policyOwner',
  'policyUnassigned',
  'profile',
  'settings',
  'sharingadmin',
  'sharingowner',
  'unverified',
  'unverifiedadmin',
  'visitor',
]

// The team each actor starts in. The Worker fixtures wrote active_organization_id
// straight into the session; without a selection the server picks the earliest
// membership, and every membership here is granted in one transaction, so the
// choice has to be made explicitly.
const teams: Record<string, string | undefined> = {
  sharingowner: 'sharing',
  sharingadmin: 'sharing',
  unverifiedadmin: 'sharing',
  outside: 'sharing',
  policyOwner: 'policy',
  policyAdmin: 'policy',
  policyMember: 'policy',
  member: 'one',
  profile: 'one',
  settings: 'one',
  directory: 'one',
  departing: 'one',
  peer: 'one',
  links: 'one',
  late: undefined,
}

// Presence checks run in their own session so switching team in one does not
// move the other, as the Worker fixtures did.
const secondSessions = ['directory-presence', 'links-presence']

// The dev sign-in route is CSRF-protected like everything else, so each browser
// asks for a token first, exactly as the client does.
async function signIn(email: string, path: string, organization?: string) {
  const context = await request.newContext({ baseURL: api })
  try {
    const cold = await context.get('/api/csrf-cookie')
    if (!cold.ok()) throw new Error(`GET /api/csrf-cookie answered ${cold.status()}`)
    const token = (await context.storageState()).cookies.find((c) => c.name === 'XSRF-TOKEN')
    if (!token) throw new Error('no CSRF cookie for ' + email)
    const response = await context.post('/api/dev/session', {
      data: { email, organization },
      headers: { 'X-XSRF-TOKEN': decodeURIComponent(token.value) },
    })
    if (!response.ok()) {
      throw new Error(`signing in ${email} answered ${response.status()}: ${await response.text()}`)
    }
    await context.storageState({ path })
  } finally {
    await context.dispose()
  }
}

export default async function globalSetup() {
  if (process.env.E2E_SKIP_SEED) return
  if (!existsSync(join(agamemnon, 'go.mod'))) {
    throw new Error(`No Go module at ${agamemnon}; set E2E_AGAMEMNON to the API folder.`)
  }
  mkdirSync(dirname(state('x')), { recursive: true })
  const seeded = execFileSync(goBinary(), ['run', '.', 'seed:e2e'], {
    cwd: agamemnon,
    env: {
      ...process.env,
      APP_ENV: process.env.APP_ENV ?? 'local',
      // The seed must reach the same database the API is serving.
      ...(process.env.E2E_DATABASE_URL ? { DATABASE_URL: process.env.E2E_DATABASE_URL } : {}),
    },
    encoding: 'utf8',
  })
  const result = JSON.parse(seeded.trim().split('\n').at(-1) ?? '{}') as {
    teams?: Record<string, string>
    members?: Record<string, string>
    expired?: { board: string; key: string }
  }
  // Hand the spec files the real identifiers: the fixtures name people the way
  // they read in the UI ('peer', 'sharingowner'), and the database names them
  // with ULIDs.
  writeFileSync(
    join(dirname(state('x')), 'fixtures.json'),
    JSON.stringify({ teams: result.teams ?? {}, members: result.members ?? {} }),
  )
  // The invitation spec opens a link that has already expired.
  if (result.expired) writeFileSync(state('expired-guest'), JSON.stringify(result.expired))
  const people = actors.filter((actor) => actor !== 'expired-guest')
  for (const actor of people) await signIn(`${actor}@example.com`, state(actor), teams[actor])
  for (const actor of secondSessions) {
    const name = actor.replace('-presence', '')
    await signIn(`${name}@example.com`, state(actor), teams[name])
  }
  // `member` also reaches the API on the plain loopback address, so the same
  // session is stored for both host names.
  const member = JSON.parse(
    await (await import('node:fs/promises')).readFile(state('member'), 'utf8'),
  )
  member.cookies = [
    ...member.cookies,
    ...member.cookies.map((cookie: { domain: string }) => ({ ...cookie, domain: '127.0.0.1' })),
  ]
  writeFileSync(state('member'), JSON.stringify(member))
}
