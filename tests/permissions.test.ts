import { describe, expect, it } from 'vitest'
import { boardPath } from '../src/domain/board-path'
import type { Command } from '../src/domain/commands'
import { canEditAsGuest } from '../src/domain/guests'
import { can, canLeave, canManageMember, ownsComment } from '../src/domain/permissions'

describe('organization authorization', () => {
  it.each(['owner', 'admin', 'member'])('applies %s grants to the actor and target', (role) => {
    const manager = role !== 'member'
    expect(can(role, 'board.read')).toBe(true)
    expect(can(role, 'board.create')).toBe(true)
    expect(can(role, 'card.update')).toBe(true)
    expect(can(role, 'list.delete')).toBe(manager)
    expect(can(role, 'board.publish')).toBe(manager)
    expect(can(role, 'board.guests')).toBe(manager)
    expect(can(role, 'board.delete')).toBe(manager)
    expect(can(role, 'card.delete')).toBe(true)
    expect(can(role, 'comment.delete')).toBe(true)
    expect(can(role, 'organization.update')).toBe(manager)
    expect(can(role, 'invitation.create')).toBe(manager)
    expect(can(role, 'invitation.cancel')).toBe(manager)
    expect(can(role, 'member.grantOwnership')).toBe(role === 'owner')
    expect(canManageMember(role, 'admin', false)).toBe(manager)
    expect(canManageMember(role, 'member', false)).toBe(manager)
    expect(canManageMember(role, 'member,owner', false)).toBe(role === 'owner')
    expect(canManageMember(role, role, true)).toBe(false)
  })

  it.each([undefined, '', 'viewer', 'constructor', 'nonmember'])(
    'rejects unrecognized role %s',
    (role) => {
      expect(can(role, 'board.read')).toBe(false)
      expect(can(role, 'board.guests')).toBe(false)
      expect(can(role, 'card.update')).toBe(false)
      expect(can(role, 'member.update')).toBe(false)
    },
  )

  it('counts owners by membership even with combined roles', () => {
    const roster = [{ role: 'admin,owner' }, { role: 'admin' }]
    expect(canLeave('admin,owner', roster)).toBe(false)
    expect(canLeave('admin', roster)).toBe(true)
    expect(canLeave('admin,owner', [...roster, { role: 'owner' }])).toBe(true)
  })
})

it('requires a recorded membership to establish comment ownership', () => {
  expect(ownsComment('a', null)).toBe(false)
  expect(ownsComment('a', 'b')).toBe(false)
  expect(ownsComment('a', 'a')).toBe(true)
})

describe('board guests', () => {
  const id = crypto.randomUUID()
  const card = { type: 'card.update', id, version: 1 } as const
  const edit = {
    ...card,
    fields: { title: 'New title', completed: true, dueDate: null, checklist: [] },
  }
  const allowed: Command[] = [
    { type: 'list.create', title: 'Drafts', color: 'violet', icon: 'none' },
    { type: 'list.update', id, title: 'Ideas' },
    { type: 'card.create', listId: id, title: 'New idea' },
    { type: 'card.move', id, listId: id, beforeId: null },
    edit,
  ]
  it('requires an editor grant and checks every field in a patch', () => {
    for (const command of allowed) {
      expect(canEditAsGuest('editor', command)).toBe(true)
      for (const role of ['viewer', 'admin', 'owner', 'editor,viewer', '']) {
        expect(canEditAsGuest(role, command)).toBe(false)
      }
    }
    for (const extra of [
      { description: 'Body' },
      { assigneeId: null },
      { labels: [] },
      { cover: null },
      { photoCover: null },
    ]) {
      expect(canEditAsGuest('editor', { ...edit, fields: { ...edit.fields, ...extra } })).toBe(
        false,
      )
    }
  })

  it('preserves a local invitation return path without authorizing arbitrary redirects', () => {
    const url = '/shared/' + id
    expect(boardPath(url)).toBe(url)
    for (const value of [
      '//example.com' + url,
      'https://example.com' + url,
      url + '?next=/settings',
      url + '/settings',
      '/shared/not-a-uuid',
    ]) {
      expect(boardPath(value)).toBeUndefined()
    }
  })
})
