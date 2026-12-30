import { defaultRoles } from 'better-auth/plugins/organization/access'
import type { Command } from './commands'

// Both Better Auth plugins use these grants. Better Auth also enforces ownership
// and last-owner invariants against the current organization membership.
export const organizationAccess = { roles: defaultRoles }
export type Role = keyof typeof defaultRoles

function rolesOf(value: string | undefined) {
  return (value ?? '').split(',').filter((role): role is Role => Object.hasOwn(defaultRoles, role))
}

export function hasRole(value: string, role: Role) {
  return rolesOf(value).includes(role)
}

// These grants apply only inside the verified organization. The server must
// still scope resource queries to it and recheck membership on live writes.
type BoardAction = 'board.read' | 'board.create' | 'board.guests' | Command['type']
const members: readonly Role[] = ['owner', 'admin', 'member']
const managers: readonly Role[] = ['owner', 'admin']
const boardGrants: Record<BoardAction, readonly Role[]> = {
  'board.read': members,
  'board.create': members,
  'board.rename': members,
  'board.assign': members,
  'board.design': members,
  'board.cover': members,
  'board.cover.remove': members,
  'board.publish': managers,
  'board.guests': managers,
  'board.delete': managers,
  'list.create': members,
  'list.update': members,
  'list.move': members,
  'list.delete': managers,
  'card.create': members,
  'card.update': members,
  'card.move': members,
  'card.delete': members,
  'comment.create': members,
  'comment.delete': members,
  'comment.react': members,
}

type OrganizationAction =
  | 'organization.update'
  | 'invitation.create'
  | 'invitation.cancel'
  | 'member.grantOwnership'
  | 'member.update'
  | 'member.delete'

export function can(value: string | undefined, action: BoardAction | OrganizationAction) {
  return rolesOf(value).some((role) => {
    const grants = organizationAccess.roles[role]
    switch (action) {
      case 'organization.update':
        return grants.authorize({ organization: ['update'] }).success
      case 'invitation.create':
        return grants.authorize({ invitation: ['create'] }).success
      case 'invitation.cancel':
        return grants.authorize({ invitation: ['cancel'] }).success
      case 'member.grantOwnership':
        return role === 'owner' && grants.authorize({ member: ['update'] }).success
      case 'member.update':
        return grants.authorize({ member: ['update'] }).success
      case 'member.delete':
        return grants.authorize({ member: ['delete'] }).success
      default:
        return boardGrants[action].includes(role)
    }
  })
}

// The role grant permits requesting deletion. The actual target must also
// belong to this membership, including for admins and owners.
export function ownsComment(memberId: string, authorId: string | null) {
  return !!authorId && memberId === authorId
}

export function canManageMember(actor: string, target: string, self: boolean) {
  return (
    !self &&
    (!hasRole(target, 'owner') || can(actor, 'member.grantOwnership')) &&
    can(actor, 'member.update') &&
    can(actor, 'member.delete')
  )
}

export function canLeave(role: string, members: readonly { role: string }[]) {
  return !hasRole(role, 'owner') || members.filter((m) => hasRole(m.role, 'owner')).length > 1
}
