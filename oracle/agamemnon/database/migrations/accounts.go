package migrations

import "context"

func createAccounts(ctx context.Context) error {
	return statements(ctx, `CREATE TABLE accounts (
        `+primaryID+`,
        provider TEXT NOT NULL CHECK(provider IN ('github','google')),
        subject TEXT NOT NULL,
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        UNIQUE(provider,subject),
        UNIQUE(user_id,provider)
    )`)
}
