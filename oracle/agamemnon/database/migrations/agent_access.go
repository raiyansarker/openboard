package migrations

import "context"

func agentAccess(ctx context.Context) error {
	return statements(ctx,
		`CREATE TABLE mcp_access (
			id INTEGER PRIMARY KEY CHECK(id=1),
			enabled INTEGER NOT NULL CHECK(enabled IN (0,1))
		)`,
		`INSERT INTO mcp_access(id,enabled) VALUES(1,1)`)
}
