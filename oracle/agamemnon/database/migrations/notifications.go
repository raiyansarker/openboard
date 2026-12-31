package migrations

import "context"

func notifications(ctx context.Context) error {
	return statements(ctx,
		`CREATE TABLE notification_preferences (
  `+primaryID+`,
  user_id TEXT NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
  assignments_in_app INTEGER NOT NULL DEFAULT 1 CHECK(assignments_in_app IN (0,1))
 )`,
		`CREATE TABLE board_notification_settings (
  `+primaryID+`,
  member_id TEXT NOT NULL REFERENCES memberships(id) ON DELETE CASCADE,
  board_id TEXT NOT NULL REFERENCES boards(id) ON DELETE CASCADE,
  mute_assignments INTEGER NOT NULL CHECK(mute_assignments IN (0,1)),
  mute_emails INTEGER NOT NULL CHECK(mute_emails IN (0,1)),
  UNIQUE(member_id,board_id)
 )`,
		`CREATE INDEX mutes_by_board ON board_notification_settings(board_id)`,
		`CREATE TABLE notifications (
  `+primaryID+`,
  recipient_id TEXT NOT NULL REFERENCES memberships(id) ON DELETE CASCADE,
  board_id TEXT NOT NULL REFERENCES boards(id) ON DELETE CASCADE,
  card_id TEXT REFERENCES cards(id) ON DELETE CASCADE,
  comment_id TEXT REFERENCES comments(id) ON DELETE CASCADE,
  actor_name TEXT NOT NULL,
  kind TEXT NOT NULL CHECK(kind IN ('board','card','description','comment','reply','chat')),
  created_at INTEGER NOT NULL,
  read_at INTEGER
 )`,
		`CREATE INDEX inbox_feed ON notifications(recipient_id,created_at DESC,id DESC)`,
		`CREATE INDEX inbox_unread ON notifications(recipient_id) WHERE read_at IS NULL`,
		`CREATE INDEX notices_by_board ON notifications(board_id)`,
		`CREATE INDEX notices_by_card ON notifications(card_id)`,
		`CREATE INDEX notices_by_comment ON notifications(comment_id)`,
		`ALTER TABLE memberships ADD COLUMN inbox_version INTEGER NOT NULL DEFAULT 0`,
		`CREATE TRIGGER inbox_added AFTER INSERT ON notifications BEGIN
   UPDATE memberships SET inbox_version=inbox_version+1 WHERE id=NEW.recipient_id;
 END`,
		`CREATE TRIGGER inbox_changed AFTER UPDATE OF read_at ON notifications WHEN OLD.read_at IS NOT NEW.read_at BEGIN
   UPDATE memberships SET inbox_version=inbox_version+1 WHERE id=NEW.recipient_id;
 END`,
		`CREATE TRIGGER inbox_removed AFTER DELETE ON notifications BEGIN
   UPDATE memberships SET inbox_version=inbox_version+1 WHERE id=OLD.recipient_id;
 END`,
	)
}
