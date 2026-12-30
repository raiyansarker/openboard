package migrations

import (
	"context"

	"go.laravel.com/db"
)

func identifyMemberships(ctx context.Context) error {
	for _, statement := range []string{
		`ALTER TABLE memberships
			ADD COLUMN id uuid NOT NULL DEFAULT gen_random_uuid() UNIQUE,
			ADD COLUMN joined_at timestamptz NOT NULL DEFAULT now()`,
		`CREATE INDEX roster ON memberships(organization_id, joined_at, id)`,
		`ALTER TABLE sessions ADD COLUMN active_membership_id uuid
			REFERENCES memberships(id) ON DELETE SET NULL`,
		`CREATE INDEX session_membership ON sessions(active_membership_id)`,
		`UPDATE sessions s SET active_membership_id=m.id
			FROM memberships m WHERE m.user_id=s.user_id AND m.active`,
		`ALTER TABLE memberships DROP COLUMN active`,
	} {
		if _, err := db.Exec(ctx, statement); err != nil {
			return err
		}
	}
	return nil
}
