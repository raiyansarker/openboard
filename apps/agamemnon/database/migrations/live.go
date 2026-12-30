package migrations

import (
	"context"

	"go.laravel.com/db"
)

func liveBoards(ctx context.Context) error {
	for _, sql := range []string{
		// Live sockets disappear on a crash. The durable events remain replayable.
		`CREATE UNLOGGED TABLE board_connections (
			id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
			board_id uuid NOT NULL REFERENCES boards ON DELETE CASCADE,
			member_id uuid NOT NULL REFERENCES memberships(id) ON DELETE CASCADE,
			session_id text NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
			expires_at timestamptz NOT NULL
		)`,
		`CREATE INDEX connections_by_board ON board_connections(board_id,member_id)`,
		`CREATE INDEX connections_by_session ON board_connections(session_id)`,
		`CREATE INDEX connections_by_member ON board_connections(member_id)`,
		`CREATE INDEX connections_by_expiry ON board_connections(expires_at)`,
		// A workspace change invalidates this session's sockets across tabs.
		`CREATE FUNCTION drop_previous_sockets() RETURNS trigger LANGUAGE plpgsql AS $$
		BEGIN
			DELETE FROM board_connections WHERE session_id=OLD.id AND member_id IS DISTINCT FROM NEW.active_membership_id;
			RETURN NEW;
		END;
		$$`,
		`CREATE TRIGGER drop_previous_sockets AFTER UPDATE OF active_membership_id ON sessions
			FOR EACH ROW WHEN (OLD.active_membership_id IS DISTINCT FROM NEW.active_membership_id)
			EXECUTE FUNCTION drop_previous_sockets()`,
		// No profile or card data crosses the notification channel.
		`CREATE FUNCTION wake_board() RETURNS trigger LANGUAGE plpgsql AS $$
		BEGIN
			PERFORM pg_notify('openboard_live', CASE WHEN TG_OP='DELETE' THEN OLD.board_id ELSE NEW.board_id END::text);
			RETURN NULL;
		END;
		$$`,
		`CREATE TRIGGER presence_changed AFTER INSERT OR DELETE ON board_connections
			FOR EACH ROW EXECUTE FUNCTION wake_board()`,
		`CREATE TRIGGER board_changed AFTER INSERT ON board_events
			FOR EACH ROW EXECUTE FUNCTION wake_board()`,
		`DELETE FROM board_events e USING boards b WHERE e.board_id=b.id AND e.revision<=b.revision-100`,
	} {
		if _, err := db.Exec(ctx, sql); err != nil {
			return err
		}
	}
	return nil
}
