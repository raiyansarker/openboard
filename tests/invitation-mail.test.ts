import { readFileSync } from 'node:fs'
import { DatabaseSync, type SQLInputValue } from 'node:sqlite'
import { drizzle } from 'drizzle-orm/d1'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { boardGuests, invitation } from '../src/db/schema'
import {
  latestDelivery,
  type MailEnv,
  mailConfig,
  queueInvitation,
} from '../src/server/invitation-mail'

const organization = {
  kind: 'organization',
  id: 'team-invite',
  email: 'guest@example.com',
  role: 'admin',
  senderId: 'manager',
  inviterName: '  Jo  Lee  ',
  organizationName: 'Field Notes',
  expiresAt: new Date('2030-01-30T01:01:00.000Z'),
} as const
const board = {
  ...organization,
  id: crypto.randomUUID(),
  kind: 'board',
  role: 'viewer',
  boardName: 'Spring issue',
} as const
type Invitation = Parameters<typeof queueInvitation>[1]

// Run the production migration and SQL, adapting only D1's statement interface.
// The SDK uses the stubbed fetch below. No real credentials or network are needed.
function testEnv(db: DatabaseSync): MailEnv {
  db.exec(readFileSync('drizzle/0017_board_invitations.sql', 'utf8'))
  return {
    DB: {
      prepare: (sql: string) => ({
        bind: (...params: SQLInputValue[]) => ({
          run: () => ({ meta: db.prepare(sql).run(...params) }),
        }),
      }),
      batch: async (statements: { run: () => unknown }[]) => statements.map((query) => query.run()),
    } as unknown as D1Database,
    BETTER_AUTH_URL: 'https://boards.example.com/',
    LOOPS_API_KEY: 'fixture-only',
    LOOPS_ORGANIZATION_INVITATION_ID: 'organization-template',
    LOOPS_BOARD_INVITATION_ID: 'board-template',
  }
}

describe('transactional invitation delivery', () => {
  let db: DatabaseSync
  let env: MailEnv
  let tasks: Promise<void>[]
  const waitUntil = (task: Promise<void>) => {
    tasks.push(task)
  }
  const queue = (invite: Invitation) => queueInvitation(env, invite, waitUntil)
  const send = vi.fn<typeof fetch>()
  const status = () =>
    db
      .prepare('SELECT status FROM invitation_mail ORDER BY rowid')
      .all()
      .map((row) => row.status)

  beforeEach(() => {
    db = new DatabaseSync(':memory:')
    env = testEnv(db)
    tasks = []
    vi.stubGlobal(
      'fetch',
      send.mockReset().mockImplementation(async () => Response.json({ success: true })),
    )
  })
  afterEach(async () => {
    await Promise.all(tasks)
    db.close()
    vi.useRealTimers()
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  it.each([
    organization,
    { ...organization, role: 'member' as const },
    board,
    { ...board, role: 'editor' as const },
  ])(
    'queues $kind for a $role before the provider responds, with the published template contract',
    async (invite) => {
      let release!: (value: Response) => void
      send.mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            release = resolve
          }),
      )
      const result = await queue(invite)
      expect(result).toBe('queued')
      expect(tasks).toHaveLength(1)
      expect(status()).toEqual(['queued'])
      release(Response.json({ success: true, emailId: 'fixture' }))
      await tasks[0]
      expect(status()).toEqual(['sent'])
      expect(send).toHaveBeenCalledTimes(1)
      const [url, init] = send.mock.calls[0]!
      expect(url).toBe('https://app.loops.so/api/v1/transactional')
      expect(init?.method).toBe('POST')
      const headers = new Headers(init?.headers)
      expect(headers.get('authorization')).toBe('Bearer fixture-only')
      expect(headers.get('idempotency-key')).toMatch(/^[a-f0-9-]{36}$/)
      const payload = JSON.parse(String(init?.body))
      const dataVariables = {
        inviterName: 'Jo Lee',
        organizationName: 'Field Notes',
        role: invite.role,
        invitationUrl:
          'https://boards.example.com/' +
          (invite.kind === 'board' ? 'shared/' : 'invitations/') +
          invite.id,
        appUrl: 'https://boards.example.com',
        expiresAt: expect.stringMatching(/Jan 30, 2030.*1:01.*UTC/),
        ...(invite.kind === 'board' ? { boardName: 'Spring issue' } : {}),
      }
      expect(payload).toEqual({
        email: invite.email,
        transactionalId: invite.kind + '-template',
        addToAudience: false,
        dataVariables,
      })
      const markup = readFileSync('emails/' + invite.kind + '-invitation.lmx', 'utf8')
      const style = markup.match(/<Style\b[^>]*>/)?.[0]
      expect(style).toContain('backgroundColor="transparent"')
      expect(style).toContain('bodyColor="transparent"')
      expect(style).toContain('borderWidth="0"')
      // Loops omits variables used only by a Section condition from the published schema.
      const content = markup.replaceAll(/<Section\b[^>]*>/g, '')
      const variables = Array.from(content.matchAll(/\{data\.(\w+)\}/g), (match) => match[1])
      expect(new Set(variables)).toEqual(new Set(Object.keys(payload.dataVariables)))
      // A mismatched condition would leave a valid invitation without a role description.
      const sections = markup.match(/<Section\b[^>]*>/g) ?? []
      const matching = sections.filter(
        (section) =>
          section.includes('if="{data.role}"') &&
          section.includes('ifOperation="equal"') &&
          section.includes(`ifValue="${payload.dataVariables.role}"`),
      )
      expect(matching).toHaveLength(1)
      const buttons = markup.match(/<Button\b[^>]*>/g)
      expect(buttons).toHaveLength(1)
      expect(buttons?.[0]).toContain('href="{data.invitationUrl}"')
      expect(buttons?.[0]).toContain('notrack="true"')
      expect(JSON.stringify(db.prepare('SELECT * FROM invitation_mail').all())).not.toContain(
        invite.email,
      )
    },
  )

  it.each([organization, board])(
    'matches $kind status to the outer invitation and releases a stuck send',
    (invite) => {
      vi.useFakeTimers({ toFake: ['Date'] })
      const client = drizzle(env.DB)
      db.exec(`
      CREATE TABLE user(id TEXT PRIMARY KEY);
      CREATE TABLE boards(id TEXT PRIMARY KEY);
      CREATE TABLE invitation(id TEXT PRIMARY KEY);
      INSERT INTO user VALUES ('manager');
      INSERT INTO boards VALUES ('one');
      INSERT INTO invitation VALUES ('team-invite');
    `)
      db.prepare('INSERT INTO board_guests VALUES (?, ?, ?, ?, ?, NULL, ?)').run(
        board.id,
        'one',
        board.email,
        board.role,
        'manager',
        Date.now() + 3600000,
      )
      const log = db.prepare('INSERT INTO invitation_mail VALUES (?,?,?,?,?,?)')
      log.run('first', invite.id, 'manager', 'hash', Date.now() - 100, 'failed')
      log.run('second', invite.id, 'manager', 'hash', Date.now(), 'queued')
      log.run('third', 'other', 'manager', 'hash', Date.now(), 'sent')
      function displayed() {
        const query = client
          .select({ delivery: latestDelivery(invite.kind).as('delivery') })
          .from(invite.kind === 'organization' ? invitation : boardGuests)
          .toSQL()
        return db.prepare(query.sql).get(...(query.params as SQLInputValue[]))?.delivery
      }
      expect(displayed()).toBe('queued')
      vi.advanceTimersByTime(36000)
      expect(displayed()).toBe('unknown')
      db.exec("UPDATE invitation_mail SET status='sent' WHERE id='second'")
      expect(displayed()).toBe('sent')
      vi.advanceTimersByTime(86400000)
      expect(displayed()).toBeNull()
    },
  )

  it('never sends with missing or unsafe configuration', async () => {
    for (const values of [
      { LOOPS_DISABLED: 'true' },
      { LOOPS_API_KEY: ' ' },
      { LOOPS_BOARD_INVITATION_ID: undefined },
      ...[
        '',
        'http://boards.example.com',
        'https://user@example.com',
        'file:///tmp/',
        'invalid',
      ].map((BETTER_AUTH_URL) => ({ BETTER_AUTH_URL })),
    ])
      expect(await queueInvitation({ ...env, ...values }, board, waitUntil)).toBe('disabled')
    expect(mailConfig({ ...env, BETTER_AUTH_URL: 'http://localhost:5173' }, 'board')?.origin).toBe(
      'http://localhost:5173',
    )
    expect(status()).toEqual([])
    expect(send).not.toHaveBeenCalled()
  })

  it('limits bursts across invitation kinds and senders, and expires old reservations', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    for (let i = 0; i < 10; i++) {
      expect(await queue(board)).toBe('queued')
      expect(await queue({ ...organization, email: 'GUEST@example.com', senderId: 'other' })).toBe(
        'limited',
      )
      vi.advanceTimersByTime(61000)
    }
    expect(await queue(organization)).toBe('limited')
    vi.advanceTimersByTime(86400000)
    expect(await queue(organization)).toBe('queued')
    await Promise.all(tasks)
    expect(status()).toEqual(['sent'])
    expect(send).toHaveBeenCalledTimes(11)
  })

  it('enforces the per-sender hourly limit across different recipients', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    for (let i = 0; i < 50; i++)
      expect(await queue({ ...board, email: `test${i}@example.com` })).toBe('queued')
    expect(await queue(organization)).toBe('limited')
    vi.advanceTimersByTime(3600001)
    expect(await queue(organization)).toBe('queued')
  })

  it('retries temporary errors with one idempotency key and stops on duplicate acknowledgement', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout'] })
    send
      .mockResolvedValueOnce(new Response(null, { status: 429 }))
      .mockResolvedValueOnce(new Response(null, { status: 503 }))
      .mockResolvedValueOnce(new Response(null, { status: 409 }))
    expect(await queue(board)).toBe('queued')
    await vi.runAllTimersAsync()
    await tasks[0]
    expect(send).toHaveBeenCalledTimes(3)
    expect(
      new Set(send.mock.calls.map(([, init]) => new Headers(init?.headers).get('idempotency-key')))
        .size,
    ).toBe(1)
    expect(status()).toEqual(['sent'])
  })

  it('records permanent errors without printing provider data or failing the invitation', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    send.mockResolvedValueOnce(Response.json({ error: organization.email }, { status: 400 }))
    expect(await queue(organization)).toBe('queued')
    await tasks[0]
    expect(send).toHaveBeenCalledTimes(1)
    expect(log.mock.calls).toEqual([['Invitation delivery failed', 'organization', 400]])
    expect(status()).toEqual(['failed'])
  })

  it('leaves a copyable invitation when the reservation fails', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    db.exec('DROP TABLE invitation_mail')
    expect(await queue(board)).toBe('failed')
    expect(tasks).toHaveLength(0)
    expect(send).not.toHaveBeenCalled()
    expect(log.mock.calls).toEqual([['Could not queue invitation', 'board']])
  })
})
