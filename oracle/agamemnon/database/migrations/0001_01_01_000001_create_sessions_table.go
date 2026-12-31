package migrations

import "context"

// Laravel supplies the opaque session token. The account it identifies has
// a text ULID, so the framework's default integer foreign key cannot be used.
func createSessionsTable(ctx context.Context) error {
	return statements(ctx,
		`CREATE TABLE sessions (
            id TEXT NOT NULL PRIMARY KEY,
            user_id TEXT REFERENCES users(id) ON DELETE CASCADE,
            ip_address TEXT,
            user_agent TEXT,
            payload TEXT NOT NULL,
            last_activity DATETIME NOT NULL
        )`,
		`CREATE INDEX sessions_user ON sessions(user_id)`,
		`CREATE INDEX sessions_activity ON sessions(last_activity)`,
	)
}
