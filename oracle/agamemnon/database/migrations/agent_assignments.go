package migrations

import "context"

func agentAssignments(ctx context.Context) error {
	return statements(ctx,
		`ALTER TABLE mcp_grants ADD COLUMN can_assign INTEGER NOT NULL DEFAULT 0
			CHECK(can_assign IN (0,1) AND (can_assign=0 OR scope='board:read board:write'))`,
		`CREATE TABLE mcp_assignments (
			`+primaryID+`,
			session_id TEXT NOT NULL REFERENCES mcp_sessions(id) ON DELETE CASCADE,
			card_id TEXT NOT NULL REFERENCES cards(id) ON DELETE CASCADE,
			previous_id TEXT,
			assignee_id TEXT NOT NULL REFERENCES memberships(id) ON DELETE CASCADE,
			version INTEGER NOT NULL,
			revision INTEGER NOT NULL,
			expires_at INTEGER NOT NULL,
			UNIQUE(session_id,card_id)
		)`,
		`CREATE INDEX mcp_assignment_cards ON mcp_assignments(card_id)`,
		`CREATE TRIGGER discard_stale_agent_assignments AFTER UPDATE OF revision ON boards
  WHEN NEW.revision<>OLD.revision AND EXISTS (SELECT 1 FROM mcp_assignments) BEGIN
   DELETE FROM mcp_assignments WHERE card_id IN (SELECT id FROM cards WHERE board_id=NEW.id);
  END`,
		`CREATE INDEX mcp_assignment_expiry ON mcp_assignments(expires_at)`,
		`CREATE TRIGGER discard_agent_assignments AFTER UPDATE OF scope,can_assign,can_comment ON mcp_grants
			WHEN OLD.scope<>NEW.scope OR OLD.can_assign<>NEW.can_assign OR OLD.can_comment<>NEW.can_comment BEGIN
				DELETE FROM mcp_assignments WHERE session_id IN (SELECT id FROM mcp_sessions WHERE grant_id=OLD.id);
			END`,
		`CREATE TRIGGER discard_agent_target AFTER UPDATE OF role ON memberships
			WHEN NEW.role<>OLD.role BEGIN
				DELETE FROM mcp_assignments WHERE assignee_id=OLD.id OR previous_id=OLD.id;
			END`)
}
