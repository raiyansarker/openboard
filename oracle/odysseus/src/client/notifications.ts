import type { BoardMute, NotificationKind, Preferences } from '../domain/notifications'
import { request } from './http'

type Settings = {
  preferences: Preferences
  digestZone: string | null
  digestAvailable: boolean
  boardOptions: (BoardMute & { id: string; title: string })[]
  available: boolean
  emailVerified: boolean
}
type Preference = { key: keyof Preferences; enabled: boolean; confirmedVersion?: number }
type BoardSettings = BoardMute & { boardId: string }
type Cursor = { createdAt: number; id: string }
type Notification = Cursor & {
  boardId: string
  boardName: string
  cardId: string | null
  cardTitle: string | null
  actor: string
  kind: NotificationKind
  readAt: number | null
}
type Page = { items: Notification[]; hasMore: boolean; unread: number }
type Filter = { member: string; unreadOnly: boolean; before?: Cursor }
type Selection = { member: string } & ({ ids: string[]; read: boolean } | { through: number })

const preferences = '/api/notifications/preferences'
export const getPreferences = () => request<Settings>(preferences)
export async function savePreference({ data }: { data: Preference }) {
  await request(preferences, data, 'PATCH')
  return data
}
export async function setDigestZone({ data }: { data: string | null }) {
  await request(preferences + '/digest', { zone: data }, 'PATCH')
  return data
}
export async function saveBoardMute({ data }: { data: BoardSettings }) {
  await request(preferences + '/board', data, 'PATCH')
  return data
}
export const unreadCount = ({ data }: { data: string }) =>
  request<number>('/api/notifications/unread?member=' + encodeURIComponent(data))
export function getNotifications({ data }: { data: Filter }) {
  const query = new URLSearchParams({ member: data.member, unreadOnly: String(data.unreadOnly) })
  if (data.before) {
    query.set('before', String(data.before.createdAt))
    query.set('beforeId', data.before.id)
  }
  return request<Page>('/api/notifications?' + query)
}
export const readNotifications = ({ data }: { data: Selection }) =>
  request('/api/notifications/read', data)
