package migrations

import (
	"context"
	"go.laravel.com/db"
)

func createAccounts(ctx context.Context) error {
	_, err := db.Exec(ctx, `CREATE TABLE accounts (
 provider text NOT NULL CHECK(provider IN ('github','google')),
 subject text NOT NULL,
 user_id bigint NOT NULL REFERENCES users ON DELETE CASCADE,
 PRIMARY KEY(provider,subject), UNIQUE(user_id,provider))`)
	return err
}
