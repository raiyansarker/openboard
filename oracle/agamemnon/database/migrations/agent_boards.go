package migrations

import "context"

func agentBoards(ctx context.Context) error {
	return statements(ctx,
		// Keep the original foreign key as the anchor for existing credentials.
		// Multi-board tools always require an explicit target, even after deletions.
		`ALTER TABLE mcp_grants ADD COLUMN multi_board INTEGER NOT NULL DEFAULT 0`,
		`CREATE TABLE mcp_grant_boards (
			grant_id TEXT NOT NULL REFERENCES mcp_grants(id) ON DELETE CASCADE,
			board_id TEXT NOT NULL REFERENCES boards(id) ON DELETE CASCADE,
			PRIMARY KEY(grant_id,board_id)
		)`,
		`CREATE INDEX mcp_board_grants ON mcp_grant_boards(board_id)`,
		`INSERT INTO mcp_grant_boards SELECT id,board_id FROM mcp_grants`,
		`CREATE TRIGGER mcp_initial_board AFTER INSERT ON mcp_grants BEGIN
			INSERT INTO mcp_grant_boards VALUES(NEW.id,NEW.board_id);
		END`,
		`CREATE TRIGGER mcp_keep_remaining_boards BEFORE DELETE ON boards BEGIN
			UPDATE mcp_grants SET board_id=coalesce((
				SELECT board_id FROM mcp_grant_boards WHERE grant_id=mcp_grants.id AND board_id<>OLD.id LIMIT 1
			),OLD.id) WHERE board_id=OLD.id AND multi_board=1;
		END`,
		`ALTER TABLE mcp_sessions ADD COLUMN activity_board TEXT`,
		`ALTER TABLE mcp_pending ADD COLUMN activity_board TEXT`)
}
