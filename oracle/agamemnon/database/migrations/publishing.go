package migrations

import "context"

func publishing(ctx context.Context) error {
	return statements(ctx,
		`ALTER TABLE boards ADD COLUMN public_key TEXT`,
		`ALTER TABLE boards ADD COLUMN published INTEGER GENERATED ALWAYS AS (public_key IS NOT NULL) VIRTUAL`,
		`CREATE UNIQUE INDEX published_boards ON boards(public_key) WHERE public_key IS NOT NULL`,
	)
}
