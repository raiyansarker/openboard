import { readFileSync, readdirSync } from 'node:fs'
import { resolve } from 'node:path'
import { expect, test } from '@playwright/test'
import { betterAuth } from 'better-auth'
import { testUtils } from 'better-auth/plugins'
import { convertV4MiniflareOptions, Miniflare, Response } from 'miniflare'

// Exercise the actual Worker and both HTTP handlers with an isolated D1 and
// a blocked provider. Every outbound request terminates in the test process.
test('team and board invitations return before Loops and finish in waitUntil', async () => {
  const baseURL = 'http://127.0.0.1'
  const secret = crypto.randomUUID()
  const { test: auth } = await betterAuth({ baseURL, secret, plugins: [testUtils()] }).$context
  const owner = await auth.saveUser(auth.createUser({ name: 'Jo', email: 'jo@example.com' }))
  const { cookies, session } = await auth.login({ userId: owner.id })
  const cookie = cookies.map(({ name, value }) => name + '=' + value).join('; ')
  const root = resolve('dist/server')
  const config = JSON.parse(readFileSync(root + '/wrangler.json', 'utf8'))
  const files = readdirSync(root + '/assets').filter((name) => name.endsWith('.js'))
  const requests: unknown[] = []
  let release!: () => void
  const provider = new Promise<void>((resolve) => {
    release = resolve
  })
  const worker = new Miniflare(
    convertV4MiniflareOptions({
      host: '127.0.0.1',
      port: 0,
      cf: false,
      compatibilityDate: config.compatibility_date,
      compatibilityFlags: config.compatibility_flags,
      modulesRoot: root,
      modules: [config.main, ...files.map((name) => 'assets/' + name)].map((file) => ({
        type: 'ESModule',
        path: resolve(root, file),
      })),
      d1Databases: ['DB'],
      durableObjects: { BOARD_ROOMS: { className: 'BoardRoom', useSQLite: true } },
      bindings: {
        BETTER_AUTH_SECRET: secret,
        BETTER_AUTH_URL: baseURL,
        GITHUB_CLIENT_ID: 'fixture',
        GITHUB_CLIENT_SECRET: 'fixture',
        LOOPS_API_KEY: 'fixture-only',
        LOOPS_ORGANIZATION_INVITATION_ID: 'team',
        LOOPS_BOARD_INVITATION_ID: 'board',
      },
      outboundService: async (request) => {
        if (
          request.url !== 'https://app.loops.so/api/v1/transactional' ||
          request.headers.get('authorization') !== 'Bearer fixture-only'
        )
          return new Response(null, { status: 403 })
        requests.push(await request.json())
        await provider
        return Response.json({ success: true, emailId: 'fixture' })
      },
    }),
  )
  try {
    const db = await worker.getD1Database('DB')
    for (const file of readdirSync('drizzle')
      .filter((name) => name.endsWith('.sql'))
      .toSorted()) {
      const statements = readFileSync('drizzle/' + file, 'utf8').split('--> statement-breakpoint')
      await db.batch(statements.filter((s) => s.trim()).map((s) => db.prepare(s)))
    }
    await db.batch([
      db.prepare(
        "INSERT INTO organization(id,name,slug,created_at) VALUES ('team','Studio','studio',0)",
      ),
      db
        .prepare(
          "INSERT INTO user(id,name,email,email_verified,created_at,updated_at) VALUES (?, 'Jo', 'jo@example.com',1,0,0)",
        )
        .bind(owner.id),
      db
        .prepare(
          "INSERT INTO session(id,token,user_id,expires_at,created_at,updated_at,active_organization_id) VALUES (?,?,?,unixepoch()+3600,0,0,'team')",
        )
        .bind(session.id, session.token, owner.id),
      db
        .prepare(
          "INSERT INTO member(id,user_id,organization_id,role,created_at) VALUES ('mgr',?,'team','owner',0)",
        )
        .bind(owner.id),
    ])
    async function post(path: string, data: object) {
      const response = await worker.dispatchFetch(baseURL + path, {
        method: 'POST',
        headers: { cookie, origin: baseURL, 'content-type': 'application/json' },
        body: JSON.stringify(data),
      })
      const body = await response.text()
      expect(response.ok, body).toBe(true)
      return JSON.parse(body)
    }
    const { board } = await post('/api/boards', { title: 'Spring issue' })
    const guests = '/api/boards/' + board.id + '/guests'
    const team = await post('/api/auth/organization/invite-member', {
      organizationId: 'team',
      email: 'member@example.com',
      role: 'member',
    })
    const guest = await post(guests, { type: 'invite', email: 'guest@example.com', role: 'editor' })
    expect(guest.mail).toBe('queued')
    const statuses = () => db.prepare('SELECT status FROM invitation_mail').raw()
    await expect.poll(() => requests.length).toBe(2)
    expect(await statuses()).toEqual([['queued'], ['queued']])
    expect(requests).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          transactionalId: 'team',
          email: 'member@example.com',
          addToAudience: false,
          dataVariables: expect.objectContaining({
            invitationUrl: baseURL + '/invitations/' + team.id,
            role: 'member',
          }),
        }),
        expect.objectContaining({
          transactionalId: 'board',
          email: 'guest@example.com',
          addToAudience: false,
          dataVariables: expect.objectContaining({
            invitationUrl: baseURL + '/shared/' + guest.id,
            role: 'editor',
            boardName: 'Spring issue',
          }),
        }),
      ]),
    )
    release()
    await expect.poll(statuses).toEqual([['sent'], ['sent']])
    expect(await post(guests, { type: 'resend', id: guest.id })).toMatchObject({ mail: 'limited' })
    expect(requests).toHaveLength(2)
  } finally {
    release()
    await worker.dispose()
  }
})
