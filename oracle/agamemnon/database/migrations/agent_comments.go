package migrations

import "context"

// Existing read and edit approvals never inherit permission to publish.
func agentComments(ctx context.Context) error {
	return statements(ctx, `ALTER TABLE mcp_grants ADD COLUMN can_comment INTEGER NOT NULL DEFAULT 0 CHECK(can_comment IN (0,1))`)
}
