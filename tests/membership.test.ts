import { readFileSync, readdirSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

describe('membership guards in D1 migrations', () => {
  let db: DatabaseSync
  beforeEach(() => {
    db = new DatabaseSync(':memory:')
    for (const file of readdirSync('drizzle')
      .filter((f) => f.endsWith('.sql'))
      .toSorted()) {
      db.exec(readFileSync('drizzle/' + file, 'utf8'))
    }
    db.exec(`
      INSERT INTO organization VALUES ('first','First','first',NULL,0,NULL),('second','Second','second',NULL,0,NULL);
      INSERT INTO user(id,name,email,email_verified,created_at,updated_at)
        VALUES ('a','A','a@example.com',1,0,0),('b','B','b@example.com',1,0,0),('c','C','c@example.com',1,0,0);
      INSERT INTO member(id,organization_id,user_id,role,created_at) VALUES
        ('first-a','first','a','owner',0), ('first-b','first','b','admin,owner',0),
        ('second-a','second','a','owner',0);
    `)
  })
  afterEach(() => db.close())

  it('keeps the last owner even when two writes initially saw two owners', () => {
    db.exec("UPDATE member SET role='member' WHERE id='first-a'")
    expect(() => db.exec("UPDATE member SET role='admin' WHERE id='first-b'")).toThrow(
      /needs an owner/,
    )
    expect(() => db.exec("DELETE FROM member WHERE id='first-b'")).toThrow(/needs an owner/)
    db.exec("UPDATE member SET role='owner' WHERE id='first-a'")
    db.exec("DELETE FROM member WHERE id='first-b'")
    expect(() => db.exec("DELETE FROM member WHERE id='first-a'")).toThrow(/needs an owner/)
    db.exec("DELETE FROM organization WHERE id='first'")
    expect(db.prepare('SELECT id FROM member').all()).toEqual([{ id: 'second-a' }])
  })

  it('cancels only outstanding invitations for the departing manager in that team', () => {
    db.exec(`
      INSERT INTO boards(id,title,organization_id,created_at,updated_at) VALUES
        ('x','One','first',1,1), ('y','Two','second',1,1);
      INSERT INTO board_guests VALUES
        ('outstanding','x','other@example.com','viewer','a',NULL,100),
        ('joined','x','c@example.com','editor','a','c',100),
        ('other-team','y','other@example.com','viewer','a',NULL,100);
      INSERT INTO invitation(id,organization_id,email,status,expires_at,created_at,inviter_id) VALUES
        ('1','first','pending@example.com','pending',100,0,'a'),
        ('2','first','joined@example.com','accepted',100,0,'a'),
        ('3','first','second@example.com','pending',100,0,'b'),
        ('4','second','pending@example.com','pending',100,0,'a');
      DELETE FROM member WHERE id='first-a';
    `)
    expect(db.prepare('SELECT id FROM board_guests ORDER BY id').all()).toEqual([
      { id: 'joined' },
      { id: 'other-team' },
    ])
    expect(
      db
        .prepare('SELECT status FROM invitation ORDER BY id')
        .all()
        .map((i) => i.status),
    ).toEqual(['canceled', 'accepted', 'pending', 'pending'])
    expect(db.prepare('PRAGMA foreign_key_check').all()).toEqual([])
  })
})
