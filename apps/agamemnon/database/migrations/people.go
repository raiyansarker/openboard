package migrations

import (
	"context"

	"go.laravel.com/db"
)

func protectRoster(ctx context.Context) error {
	for _, statement := range []string{
		`ALTER TABLE memberships ADD UNIQUE (organization_id, id)`,
		// Rows are pending offers. Acceptance, rejection and cancellation
		// consume the row. Rejoining creates a different membership ID.
		`CREATE TABLE invitations (
			id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
			organization_id uuid NOT NULL,
			inviter_id uuid NOT NULL,
			email text NOT NULL CHECK(email=lower(email)),
			role text NOT NULL CHECK(role IN ('member','admin')),
			expires_at timestamptz NOT NULL DEFAULT (now() + interval '48 hours'),
			FOREIGN KEY (organization_id, inviter_id)
				REFERENCES memberships(organization_id, id) ON DELETE CASCADE,
			UNIQUE(organization_id, email)
		)`,
		`CREATE INDEX invitation_inbox ON invitations(email,expires_at)`,
		`CREATE FUNCTION protect_membership() RETURNS trigger LANGUAGE plpgsql AS $$
		BEGIN
			IF OLD.role='owner' AND (TG_OP='DELETE' OR NEW.role<>'owner') THEN
				PERFORM id FROM organizations WHERE id=OLD.organization_id FOR UPDATE;
				IF FOUND AND NOT EXISTS (
					SELECT 1 FROM memberships WHERE organization_id=OLD.organization_id
					AND id<>OLD.id AND role='owner'
				) THEN
					RAISE EXCEPTION 'An organization must keep an owner' USING ERRCODE='23514';
				END IF;
			END IF;
			IF TG_OP='DELETE' THEN RETURN OLD; END IF;
			IF NEW.role='member' AND OLD.role<>'member' THEN
				DELETE FROM invitations WHERE organization_id=OLD.organization_id AND inviter_id=OLD.id;
			END IF;
			RETURN NEW;
		END;
		$$`,
		`CREATE TRIGGER protect_membership BEFORE UPDATE OF role OR DELETE ON memberships
			FOR EACH ROW EXECUTE FUNCTION protect_membership()`,
	} {
		if _, err := db.Exec(ctx, statement); err != nil {
			return err
		}
	}
	return nil
}
