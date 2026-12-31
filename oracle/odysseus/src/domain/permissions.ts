import type { Command } from './commands'

// Roles are ranked owner > admin > member. Agamemnon holds the same table in
// policies/permissions.go and is the authority on every write; these grants only
// decide which controls the UI offers.
const roles = ['owner', 'admin', 'member'] as const
export type Role = (typeof roles)[number]

function rolesOf(value: string | undefined) {
  return (value ?? '')
    .split(',')
    .filter((role): role is Role => (roles as readonly string[]).includes(role))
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
  'list.archive-completed': members,
  'card.archive': members,
  'card.restore': members,
  'cards.undo-archive': members,
  'cards.restore-all': members,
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

// Ownership is a rank above admin, not a separate vocabulary.
const organizationGrants: Record<OrganizationAction, readonly Role[]> = {
  'organization.update': managers,
  'invitation.create': managers,
  'invitation.cancel': managers,
  'member.grantOwnership': ['owner'],
  'member.update': managers,
  'member.delete': managers,
}

export function can(value: string | undefined, action: BoardAction | OrganizationAction) {
  const grants =
    (organizationGrants as Record<string, readonly Role[]>)[action] ??
    (boardGrants as Record<string, readonly Role[]>)[action]
  return rolesOf(value).some((role) => grants?.includes(role) ?? false)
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
