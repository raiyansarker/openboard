package migrations

import "context"

func createMemberships(ctx context.Context) error {
	return statements(ctx,
		`CREATE TABLE organizations (`+primaryID+`, name TEXT NOT NULL)`,
		`CREATE TABLE memberships (
            `+primaryID+`,
            user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
            organization_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
            role TEXT NOT NULL CHECK(role IN ('owner','admin','member')),
            joined_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
            UNIQUE(user_id,organization_id),
            UNIQUE(organization_id,id)
        )`,
		`CREATE INDEX roster ON memberships(organization_id,joined_at,id)`,
		`ALTER TABLE sessions ADD COLUMN active_membership_id TEXT REFERENCES memberships(id) ON DELETE SET NULL`,
		`CREATE INDEX session_membership ON sessions(active_membership_id)`,
	)
}
