export const notificationKinds = [
  'board',
  'card',
  'description',
  'comment',
  'reply',
  'chat',
] as const
export type NotificationKind = (typeof notificationKinds)[number]

export const emailCategories = ['assignmentEmail', 'mentionEmail'] as const
export type EmailCategory = (typeof emailCategories)[number]
export const consentVersion = 1

export const defaultPreferences = {
  assignmentsInApp: true,
  assignmentEmail: false,
  mentionEmail: false,
}
export type Preferences = typeof defaultPreferences
export function isAssignment(kind: NotificationKind) {
  return kind === 'board' || kind === 'card'
}
export type BoardMute = { muteAssignments: boolean; muteEmails: boolean }
export function channels(
  kind: NotificationKind,
  preferences: Preferences = defaultPreferences,
  board?: BoardMute | null,
) {
  return isAssignment(kind)
    ? {
        inApp: preferences.assignmentsInApp && !board?.muteAssignments,
        email: preferences.assignmentEmail && !board?.muteEmails,
      }
    : { inApp: true, email: preferences.mentionEmail && !board?.muteEmails }
}

export const activity = {
  board: 'assigned you to a board',
  card: 'assigned you to a card',
  description: 'mentioned you in a description',
  comment: 'mentioned you in a comment',
  reply: 'mentioned you in a reply',
  chat: 'mentioned you in board chat',
} satisfies Record<NotificationKind, string>

export function notificationSearch(kind: NotificationKind, cardId: string | null) {
  if (kind === 'chat') return { chat: true }
  if (!cardId) return {}
  return { card: cardId, comments: kind === 'comment' || kind === 'reply' ? true : undefined }
}
