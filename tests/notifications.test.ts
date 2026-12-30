import { readFileSync } from 'node:fs'
import { DatabaseSync, type SQLInputValue } from 'node:sqlite'
import { afterEach, expect, it, vi } from 'vitest'
import type { Notice } from '../src/db/notifications'
import { channels, notificationKinds } from '../src/domain/notifications'
import { deliverNotifications } from '../src/server/notification-mail'

afterEach(() => vi.unstubAllGlobals())

it('keeps email off unless the recipient opts in to that category', () => {
  for (const kind of notificationKinds) {
    expect(channels(kind)).toEqual({ inApp: true, email: false })
    const assignment = kind === 'board' || kind === 'card'
    expect(
      channels(kind, { assignmentsInApp: false, assignmentEmail: true, mentionEmail: false }),
    ).toEqual({
      inApp: !assignment,
      email: assignment,
    })
  }
})

it('checks current consent, membership and verified email at dispatch', async () => {
  const db = new DatabaseSync(':memory:')
  const send = vi.fn<typeof fetch>(async () => Response.json({ success: true }))
  vi.stubGlobal('fetch', send)
  const env = {
    DB: {
      prepare: (sql: string) => ({
        bind: (...params: SQLInputValue[]) => ({
          raw: async () => {
            const stmt = db.prepare(sql)
            stmt.setReturnArrays(true)
            return stmt.all(...params)
          },
        }),
      }),
    } as unknown as D1Database,
    BETTER_AUTH_URL: 'https://boards.example.com',
    LOOPS_API_KEY: 'fixture-only',
    LOOPS_ACTIVITY_ID: 'activity',
  }
  const mention: Notice = {
    id: 'notice',
    recipientId: 'm',
    actorName: 'Alex',
    kind: 'comment',
    boardId: 'b',
    cardId: 'c',
    createdAt: 1,
  }
  const queue = [mention, { ...mention, id: 'assignment', kind: 'card' as const }]
  try {
    db.exec(`
      CREATE TABLE user(id TEXT PRIMARY KEY,email TEXT,email_verified INTEGER);
      CREATE TABLE member(id TEXT PRIMARY KEY,user_id TEXT,organization_id TEXT,role TEXT);
      CREATE TABLE boards(id TEXT PRIMARY KEY,organization_id TEXT,title TEXT);
      CREATE TABLE cards(id TEXT PRIMARY KEY,board_id TEXT,title TEXT);
      CREATE TABLE comments(id TEXT PRIMARY KEY);
      INSERT INTO user VALUES ('u','recipient@example.com',1);
      INSERT INTO member VALUES ('m','u','o','member');
      INSERT INTO boards VALUES ('b','o','Launch');
      INSERT INTO cards VALUES ('c','b','Design');
    `)
    db.exec(readFileSync('drizzle/0019_notifications.sql', 'utf8'))
    await deliverNotifications(env, queue)
    db.exec("INSERT INTO notification_preferences(user_id,mention_email) VALUES('u',1)")
    await deliverNotifications({ ...env, LOOPS_DISABLED: 'true' }, queue)
    expect(send).not.toHaveBeenCalled()
    await deliverNotifications(env, queue)
    expect(send).toHaveBeenCalledTimes(1)
    expect(JSON.parse(String(send.mock.calls[0]?.[1]?.body))).toMatchObject({
      email: 'recipient@example.com',
      transactionalId: 'activity',
      addToAudience: false,
      dataVariables: {
        activityUrl: 'https://boards.example.com/b/b?card=c&comments=true',
        title: 'Design',
        boardName: 'Launch',
      },
    })
    db.exec('UPDATE notification_preferences SET mention_email=0')
    await deliverNotifications(env, queue)
    db.exec(
      'UPDATE notification_preferences SET assignment_email=1; UPDATE user SET email_verified=0',
    )
    await deliverNotifications(env, queue)
    db.exec("UPDATE user SET email_verified=1; UPDATE member SET organization_id='other'")
    await deliverNotifications(env, queue)
    expect(send).toHaveBeenCalledTimes(1)
  } finally {
    db.close()
  }
})
