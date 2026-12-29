import { describe, expect, it } from 'vitest'
import { can, canLeave, canManageMember, ownsComment } from '../src/domain/permissions'

describe('organization authorization', () => {
  it.each(['owner', 'admin', 'member'])('applies %s grants to the actor and target', (role) => {
    const manager = role !== 'member'
    expect(can(role, 'board.read')).toBe(true)
    expect(can(role, 'board.create')).toBe(true)
    expect(can(role, 'card.update')).toBe(true)
    expect(can(role, 'list.delete')).toBe(manager)
    expect(can(role, 'board.publish')).toBe(manager)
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
