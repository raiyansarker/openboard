package migrations

import "context"

// Ephemeral activity from the original transport has no session credential.
// Keep the grants and audit history. Clients initialize fresh sessions.
func agentSessions(ctx context.Context) error {
	return statements(ctx,
		`ALTER TABLE mcp_grants ADD COLUMN last_used_at INTEGER`,
		`CREATE TABLE mcp_sessions (
   `+primaryID+`,
   grant_id TEXT NOT NULL REFERENCES mcp_grants(id) ON DELETE CASCADE,
   session_hash TEXT NOT NULL UNIQUE,
   session_until INTEGER NOT NULL,
   action TEXT CHECK(action IN ('viewing','editing','coordinating')),
   card_id TEXT,
   expires_at INTEGER NOT NULL DEFAULT 0
 )`,
		`CREATE INDEX mcp_session_grants ON mcp_sessions(grant_id)`,
		`CREATE INDEX mcp_session_expiry ON mcp_sessions(session_until)`,
		`DROP TABLE mcp_activity`)
}
