import type { Command } from './commands'

export type Role = 'member' | 'admin' | 'owner'
type Action =
  | 'board.read'
  | 'board.create'
  | 'board.guests'
  | Command['type']
  | 'organization.update'
  | 'invitation.create'
  | 'invitation.cancel'
  | 'member.grantOwnership'
  | 'member.update'
  | 'member.delete'

// Role descriptions for the UI. Agamemnon checks each action against the
// persisted membership and resource, including target-specific restrictions.
export function can(role: string | undefined, action: Action) {
  if (role === 'owner') return true
  if (role === 'admin') return action !== 'member.grantOwnership'
  if (role !== 'member') return false
  return ![
    'board.delete',
    'board.publish',
    'board.guests',
    'list.delete',
    'organization.update',
    'invitation.create',
    'invitation.cancel',
    'member.grantOwnership',
    'member.update',
    'member.delete',
  ].includes(action)
}

export function ownsComment(memberId: string, authorId: string | null) {
  return !!authorId && memberId === authorId
}
