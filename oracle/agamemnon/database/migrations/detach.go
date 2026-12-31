package migrations

import "context"

// Detaches live presence from the sessions table. A session now lives in its
// cookie, so there is no row to cascade from and no column to watch: the lease
// a socket renews while it is open is the only record of attendance, and the
// handler deletes those leases when the session changes or ends.
func detachSessions(ctx context.Context) error {
	return statements(ctx,
		// The trigger reads board_connections, so it goes before the table does.
		`DROP TRIGGER IF EXISTS drop_previous_sockets`,
		`DROP INDEX IF EXISTS session_membership`,
		`ALTER TABLE sessions DROP COLUMN active_membership_id`,
		`CREATE TABLE board_connections_next (
            `+primaryID+`,
            board_id TEXT NOT NULL REFERENCES boards(id) ON DELETE CASCADE,
            member_id TEXT NOT NULL REFERENCES memberships(id) ON DELETE CASCADE,
            session_id TEXT NOT NULL,
            expires_at INTEGER NOT NULL
        )`,
		`INSERT INTO board_connections_next(id,board_id,member_id,session_id,expires_at)
            SELECT id,board_id,member_id,session_id,expires_at FROM board_connections`,
		`DROP TABLE board_connections`,
		`ALTER TABLE board_connections_next RENAME TO board_connections`,
		`CREATE INDEX connections_by_board ON board_connections(board_id,member_id)`,
		`CREATE INDEX connections_by_session ON board_connections(session_id)`,
		`CREATE INDEX connections_by_member ON board_connections(member_id)`,
		`CREATE INDEX connections_by_expiry ON board_connections(expires_at)`,
	)
}
