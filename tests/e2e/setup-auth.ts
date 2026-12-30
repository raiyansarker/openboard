// Create real Better Auth browser sessions in the isolated local Playwright database.
// The production Worker never loads the test plugin.
import { existsSync, statSync, writeFileSync } from 'node:fs'
import { betterAuth } from 'better-auth'
import { testUtils } from 'better-auth/plugins'

const baseURL = 'http://127.0.0.1:8791'
const dir = '.wrangler/test-state'
const secret = process.env.TEST_AUTH_SECRET
if (!secret) throw new Error('Missing test secret')
// The Cloudflare Vite plugin copies local preview credentials into the build.
// Only use the synthetic bindings supplied by Playwright in the test Worker.
const preview = 'dist/server/.dev.vars'
writeFileSync(preview, 'LOOPS_DISABLED=true\n', { mode: 0o600 })
// Overwriting a file preserves its permissions. Check the build's mode too.
if (process.platform !== 'win32' && (statSync(preview).mode & 0o077) !== 0)
  throw new Error('Worker preview secrets must be readable only by the owner.')
if (existsSync('dist/client/.dev.vars'))
  throw new Error('Worker preview secrets must stay outside client assets.')
const auth = betterAuth({ baseURL, secret, plugins: [testUtils()] })
const { test } = await auth.$context
const statements = [
  "DELETE FROM boards WHERE organization_id='sharing';",
  "DELETE FROM organization WHERE id='sharing';",
  "INSERT INTO organization(id,name,slug,created_at) VALUES ('sharing','Sharing','sharing',unixepoch());",
  "DELETE FROM boards WHERE organization_id IN (SELECT id FROM organization WHERE id IN ('one','two','three','four','policy') OR slug IN ('north-star-team','second-team'));",
  "DELETE FROM organization WHERE id IN ('one','two','three','four','policy') OR slug IN ('north-star-team','second-team');",
  "INSERT INTO organization(id,name,slug,created_at) VALUES ('one','Stone','stone',unixepoch()),('two','Ocean','ocean',unixepoch()),('three','Arc Studio','arc-studio',unixepoch()),('four','Cedar','cedar',unixepoch()),('policy','Policy','policy',unixepoch());",
]
// Keep independent account, invitation and switching tests on separate sessions.
// Two members deliberately share a name to verify presence and reaction identity.
const fixtures = {
  sharingowner: { name: 'Remy', teams: { sharing: 'owner' } },
  sharingadmin: { name: 'Lou', teams: { sharing: 'admin' } },
  joiner: { name: 'Aubrey', teams: {} },
  pending: { name: 'Kai', teams: {} },
  late: { name: 'Finn', teams: {} },
  unverifiedadmin: { name: 'Quinn', teams: { sharing: 'admin' } },
  visitor: { name: 'Nora Guest', teams: {} },
  unverified: { name: 'Emery', teams: {} },
  contributor: { name: 'Casey', teams: {} },
  boardonly: { name: 'Rowan', teams: {} },
  outside: { name: 'Mina', teams: { sharing: 'member' } },
  policyUnassigned: { name: 'Dev', teams: {} },
  policyOwner: { name: 'Lee', teams: { policy: 'owner' } },
  policyAdmin: { name: 'Sam', teams: { policy: 'admin' } },
  policyMember: { name: 'Lee', teams: { policy: 'member' } },
  member: { name: 'Robin', teams: { one: 'owner' } },
  first: { name: 'Taylor', teams: {} },
  profile: { name: 'Robin Hillard', teams: { one: 'owner' } },
  settings: { name: 'Maya Chen', teams: { one: 'owner', two: 'member' } },
  invited: { name: 'Noor Ali', teams: {} },
  directory: { name: 'Avery Lane', teams: { one: 'member', three: 'owner' } },
  departing: { name: 'Eli Baker', teams: { one: 'member' } },
  peer: { name: 'Robin', teams: { one: 'member', three: 'member' } },
  links: { name: 'Noah Park', teams: { one: 'member', four: 'owner' } },
}
for (const [key, { name, teams }] of Object.entries(fixtures)) {
  // Distinguish same-name members so an avatar mix-up is observable.
  const picture =
    key === 'peer' ? 'bloom' : key === 'links' ? 'orbit' : key === 'directory' ? 'weave' : 'tide'
  const user = await test.saveUser(test.createUser({ name, email: `${key}@example.com` }))
  statements.push(
    `DELETE FROM user WHERE email='${user.email}';`,
    `INSERT INTO user(id,name,email,image,email_verified,created_at,updated_at) VALUES ('${user.id}','${name}','${user.email}','/covers/${picture}.svg',${key.startsWith('unverified') ? 0 : 1},unixepoch(),unixepoch());`,
  )
  // Switching teams changes the session in D1. Give presence checks their
  // own sessions for the same users so they stay in the original team.
  const sessions = key === 'links' || key === 'directory' ? [key, key + '-presence'] : [key]
  for (const file of sessions) {
    const { cookies, session } = await test.login({ userId: user.id })
    // Photo cache tests use localhost as a second origin on the same isolated Worker.
    if (key === 'member')
      cookies.push(...cookies.map((cookie) => ({ ...cookie, domain: 'localhost' })))
    writeFileSync(`${dir}/${file}.json`, JSON.stringify({ cookies, origins: [] }))
    statements.push(
      `INSERT INTO session(id,token,user_id,expires_at,created_at,updated_at,active_organization_id) VALUES ('${session.id}','${session.token}','${user.id}',unixepoch()+3600,unixepoch(),unixepoch(),${key === 'member' ? 'NULL' : "'one'"});`,
    )
  }
  for (const [team, role] of Object.entries(teams)) {
    const memberId = team === 'one' ? key : `${team}-${key}`
    statements.push(
      `INSERT INTO member(id,user_id,organization_id,role,created_at) VALUES ('${memberId}','${user.id}','${team}','${role}',unixepoch());`,
    )
  }
}
const expired = { board: crypto.randomUUID(), key: crypto.randomUUID() }
statements.push(
  `INSERT INTO boards(id, title, organization_id, created_at, updated_at) VALUES ('${expired.board}','Late invitation','sharing',0,0);`,
  `INSERT INTO board_guests(id,board_id,email,role,inviter_id,expires_at)
   SELECT '${expired.key}','${expired.board}','late@example.com','editor',user_id,1 FROM member WHERE id='sharing-sharingowner';`,
)
writeFileSync(`${dir}/expired-guest.json`, JSON.stringify(expired))
writeFileSync(`${dir}/sessions.sql`, statements.join('\n'))
