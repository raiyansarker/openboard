package migrations

import "context"

func agentPending(ctx context.Context) error {
	return statements(ctx,
		`ALTER TABLE mcp_sessions ADD COLUMN protocol TEXT`,
		// One outstanding write per session. No arguments or client request
		// identifiers are sent to viewers or kept after the request ends.
		`CREATE TABLE mcp_pending (
			`+primaryID+`,
			session_id TEXT NOT NULL UNIQUE REFERENCES mcp_sessions(id) ON DELETE CASCADE,
			request_hash TEXT NOT NULL,
			tool TEXT NOT NULL CHECK(tool IN ('create_card','update_card','claim_card','move_card','post_comment','post_handoff','report_blocker')),
			card_id TEXT REFERENCES cards(id) ON DELETE CASCADE,
			expires_at INTEGER NOT NULL
		)`,
		`CREATE TRIGGER revoke_agent_on_role_change AFTER UPDATE OF role ON memberships
			WHEN NEW.role<>OLD.role BEGIN
				DELETE FROM mcp_grants WHERE member_id=OLD.id;
			END`)
}
