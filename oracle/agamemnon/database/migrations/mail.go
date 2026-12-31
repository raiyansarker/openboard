package migrations

import "context"

// mail adds the columns and tables that transactional email needs: the two
// email switches and the digest timezone on a person's preferences, an
// append-only consent log, the digest queue, and one row per invitation
// delivery attempt so the guest list can show what happened.
func mail(ctx context.Context) error {
	return statements(ctx,
		`ALTER TABLE notification_preferences ADD COLUMN assignment_email INTEGER NOT NULL DEFAULT 0 CHECK(assignment_email IN (0,1))`,
		`ALTER TABLE notification_preferences ADD COLUMN mention_email INTEGER NOT NULL DEFAULT 0 CHECK(mention_email IN (0,1))`,
		`ALTER TABLE notification_preferences ADD COLUMN digest_zone TEXT`,
		// A consent is a dated record, so an integer key keeps the log in
		// the order it was written without needing a sortable identifier.
		`CREATE TABLE email_consents (
   id INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
   user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
   category TEXT NOT NULL CHECK(category IN ('assignmentEmail','mentionEmail')),
   enabled INTEGER NOT NULL CHECK(enabled IN (0,1)),
   version INTEGER NOT NULL,
   created_at INTEGER NOT NULL
 )`,
		`CREATE INDEX email_consent_user ON email_consents(user_id,id)`,
		// Digest rows wait here until the scheduled command sends them, so a
		// notification can arrive at 09:00 in the recipient's own zone.
		`CREATE TABLE activity_mail (
   `+primaryID+`,
   recipient_id TEXT NOT NULL REFERENCES memberships(id) ON DELETE CASCADE,
   actor_name TEXT NOT NULL,
   kind TEXT NOT NULL CHECK(kind IN ('board','card','description','comment','reply','chat')),
   board_id TEXT NOT NULL REFERENCES boards(id) ON DELETE CASCADE,
   card_id TEXT REFERENCES cards(id) ON DELETE CASCADE,
   comment_id TEXT REFERENCES comments(id) ON DELETE CASCADE,
   created_at INTEGER NOT NULL,
   digest_at INTEGER NOT NULL
 )`,
		`CREATE INDEX activity_mail_digest ON activity_mail(digest_at,recipient_id)`,
		`CREATE INDEX activity_mail_by_recipient ON activity_mail(recipient_id)`,
		// One row per attempt, keyed by the attempt so a retry cannot bill a
		// second email for the same invitation. invitation_id stays unkeyed
		// because it names either an organization invitation or a board
		// guest.
		`CREATE TABLE invitation_mail (
   `+primaryID+`,
   invitation_id TEXT NOT NULL,
   sender_id TEXT NOT NULL,
   recipient_hash TEXT NOT NULL,
   queued_at INTEGER NOT NULL,
   status TEXT NOT NULL CHECK(status IN ('queued','sent','failed'))
 )`,
		`CREATE INDEX mail_by_invitation ON invitation_mail(invitation_id,queued_at)`,
		`CREATE INDEX mail_by_sender ON invitation_mail(sender_id,queued_at)`,
		`CREATE INDEX mail_by_recipient ON invitation_mail(recipient_hash,queued_at)`,
		`CREATE INDEX mail_expiry ON invitation_mail(queued_at)`,
	)
}
