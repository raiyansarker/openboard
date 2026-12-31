package migrations

import "context"

func createUsersTable(ctx context.Context) error {
	return statements(ctx, `CREATE TABLE users (
        `+primaryID+`,
        name TEXT NOT NULL,
        email TEXT NOT NULL UNIQUE,
        email_verified_at DATETIME,
        password TEXT NOT NULL,
        remember_token TEXT,
        created_at DATETIME,
        updated_at DATETIME
    )`)
}
