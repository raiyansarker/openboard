// Notification preferences and the paged inbox live on the API. These keep
// their original names so the settings page and the inbox are unchanged.
export {
  getNotifications,
  getPreferences,
  readNotifications,
  saveBoardMute,
  savePreference,
  setDigestZone,
  unreadCount,
} from '../client/notifications'
