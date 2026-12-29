// Create real Better Auth browser sessions in the isolated local Playwright database.
// The production Worker never loads the test plugin.
import { writeFileSync } from 'node:fs'
import { betterAuth } from 'better-auth'
import { testUtils } from 'better-auth/plugins'

const baseURL = 'http://127.0.0.1:8791'
const dir = '.wrangler/test-state'
const secret = process.env.TEST_AUTH_SECRET
if (!secret) throw new Error('Missing test secret')
const auth = betterAuth({ baseURL, secret, plugins: [testUtils()] })
const { test } = await auth.$context
const statements = [
  "DELETE FROM boards WHERE organization_id IN (SELECT id FROM organization WHERE id IN ('one','two','three','four','policy') OR slug IN ('north-star-team','second-team'));",
  "DELETE FROM organization WHERE id IN ('one','two','three','four','policy') OR slug IN ('north-star-team','second-team');",
  "INSERT INTO organization(id,name,slug,created_at) VALUES ('one','Stone','stone',unixepoch()),('two','Ocean','ocean',unixepoch()),('three','Arc Studio','arc-studio',unixepoch()),('four','Cedar','cedar',unixepoch()),('policy','Policy','policy',unixepoch());",
]
// Keep independent account, invitation and switching tests on separate sessions.
// Two members deliberately share a name to verify presence and reaction identity.
const fixtures = {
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
  const { cookies, session } = await test.login({ userId: user.id })
  // Photo cache tests use localhost as a second origin on the same isolated Worker.
  if (key === 'member')
    cookies.push(...cookies.map((cookie) => ({ ...cookie, domain: 'localhost' })))
  writeFileSync(`${dir}/${key}.json`, JSON.stringify({ cookies, origins: [] }))
  statements.push(
    `DELETE FROM user WHERE email='${user.email}';`,
    `INSERT INTO user(id,name,email,image,email_verified,created_at,updated_at) VALUES ('${user.id}','${name}','${user.email}','/covers/${picture}.svg',1,unixepoch(),unixepoch());`,
    `INSERT INTO session(id,token,user_id,expires_at,created_at,updated_at,active_organization_id) VALUES ('${session.id}','${session.token}','${user.id}',unixepoch()+3600,unixepoch(),unixepoch(),${key === 'member' ? 'NULL' : "'one'"});`,
  )
  for (const [team, role] of Object.entries(teams)) {
    const memberId = team === 'one' ? key : `${team}-${key}`
    statements.push(
      `INSERT INTO member(id,user_id,organization_id,role,created_at) VALUES ('${memberId}','${user.id}','${team}','${role}',unixepoch());`,
    )
  }
}
writeFileSync(`${dir}/sessions.sql`, statements.join('\n'))
