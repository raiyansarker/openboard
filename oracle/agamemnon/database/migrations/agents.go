package migrations

import "context"

func agents(ctx context.Context) error {
	return statements(ctx,
		`CREATE TABLE mcp_clients (`+primaryID+`, name TEXT NOT NULL, redirect_uri TEXT NOT NULL, created_at INTEGER NOT NULL DEFAULT (unixepoch()))`,
		// Each approval has one credential family. Only hashes of credentials are stored.
		`CREATE TABLE mcp_grants (`+primaryID+`,
            member_id TEXT NOT NULL REFERENCES memberships(id) ON DELETE CASCADE,
            board_id TEXT NOT NULL REFERENCES boards(id) ON DELETE CASCADE,
            client_id TEXT NOT NULL, client TEXT NOT NULL, email TEXT NOT NULL,
            scope TEXT NOT NULL CHECK(scope IN ('board:read','board:read board:write')),
            expires_at INTEGER NOT NULL, resource TEXT,
            code_hash TEXT UNIQUE, challenge TEXT, redirect_uri TEXT,
            access_hash TEXT UNIQUE, access_until INTEGER, refresh_hash TEXT UNIQUE)`,
		`CREATE INDEX mcp_by_member ON mcp_grants(member_id)`,
		`CREATE TRIGGER revoke_agents_on_email_change AFTER UPDATE OF email ON users
            WHEN OLD.email<>NEW.email BEGIN
                DELETE FROM mcp_grants WHERE member_id IN (SELECT id FROM memberships WHERE user_id=OLD.id);
            END`,
		`CREATE INDEX mcp_by_board ON mcp_grants(board_id)`,
		`CREATE INDEX mcp_expiry ON mcp_grants(expires_at)`,
		`CREATE TABLE mcp_used_refresh (hash TEXT PRIMARY KEY, grant_id TEXT NOT NULL REFERENCES mcp_grants(id) ON DELETE CASCADE)`,
		`CREATE INDEX mcp_family ON mcp_used_refresh(grant_id)`,
		`CREATE TABLE mcp_activity (grant_id TEXT PRIMARY KEY REFERENCES mcp_grants(id) ON DELETE CASCADE,
            action TEXT NOT NULL, card_id TEXT, expires_at INTEGER NOT NULL)`,
		// Attribution survives disconnection, but never outlives its board.
		`CREATE TABLE mcp_changes (board_id TEXT NOT NULL REFERENCES boards(id) ON DELETE CASCADE,
            revision INTEGER NOT NULL, member_id TEXT NOT NULL, client TEXT NOT NULL, tool TEXT NOT NULL,
            card_id TEXT, created_at INTEGER NOT NULL DEFAULT (unixepoch()), PRIMARY KEY(board_id,revision))`,
		`CREATE INDEX mcp_member_history ON mcp_changes(member_id, created_at DESC)`)
}
