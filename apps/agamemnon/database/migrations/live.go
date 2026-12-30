package migrations

import "context"

func liveBoards(ctx context.Context) error {
	return statements(ctx,
		`CREATE TABLE board_connections (
            `+primaryID+`,
            board_id TEXT NOT NULL REFERENCES boards(id) ON DELETE CASCADE,
            member_id TEXT NOT NULL REFERENCES memberships(id) ON DELETE CASCADE,
            session_id TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
            expires_at INTEGER NOT NULL
        )`,
		`CREATE INDEX connections_by_board ON board_connections(board_id,member_id)`,
		`CREATE INDEX connections_by_session ON board_connections(session_id)`,
		`CREATE INDEX connections_by_member ON board_connections(member_id)`,
		`CREATE INDEX connections_by_expiry ON board_connections(expires_at)`,
		`CREATE TRIGGER drop_previous_sockets AFTER UPDATE OF active_membership_id ON sessions
            WHEN OLD.active_membership_id IS NOT NEW.active_membership_id
            BEGIN
                DELETE FROM board_connections WHERE session_id=OLD.id AND member_id IS NOT NEW.active_membership_id;
            END`,
	)
}
