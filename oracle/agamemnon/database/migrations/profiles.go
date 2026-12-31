package migrations

import "context"

func profiles(ctx context.Context) error {
	return statements(ctx,
		`ALTER TABLE users ADD COLUMN image TEXT CHECK(length(image)<=65536)`,
		`ALTER TABLE organizations ADD COLUMN logo TEXT CHECK(length(logo)<=65536)`,
		`ALTER TABLE organizations ADD COLUMN slug TEXT CHECK(length(slug) BETWEEN 1 AND 48)`,
		`UPDATE organizations SET slug=id`,
		`CREATE UNIQUE INDEX organization_handles ON organizations(slug COLLATE NOCASE)`,
	)
}

func providerAvatars(ctx context.Context) error {
	return statements(ctx,
		`ALTER TABLE users ADD COLUMN image_override BOOLEAN NOT NULL DEFAULT FALSE`,
		`UPDATE users SET image_override=TRUE WHERE image IS NOT NULL`,
	)
}
