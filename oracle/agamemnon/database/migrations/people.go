package migrations

import "context"

func protectRoster(ctx context.Context) error {
	const lastOwner = `OLD.role='owner'
        AND EXISTS(SELECT 1 FROM organizations WHERE id=OLD.organization_id)
        AND NOT EXISTS(SELECT 1 FROM memberships WHERE organization_id=OLD.organization_id
            AND id<>OLD.id AND role='owner')`
	return statements(ctx,
		`CREATE TABLE invitations (
            `+primaryID+`,
            organization_id TEXT NOT NULL,
            inviter_id TEXT NOT NULL,
            email TEXT NOT NULL CHECK(email=lower(email)),
            role TEXT NOT NULL CHECK(role IN ('member','admin')),
            expires_at DATETIME NOT NULL DEFAULT (datetime('now','+48 hours')),
            FOREIGN KEY (organization_id,inviter_id) REFERENCES memberships(organization_id,id) ON DELETE CASCADE,
            UNIQUE(organization_id,email)
        )`,
		`CREATE INDEX invitation_inbox ON invitations(email,expires_at)`,
		`CREATE TRIGGER keep_owner_on_delete BEFORE DELETE ON memberships WHEN `+lastOwner+`
            BEGIN SELECT RAISE(ABORT,'An organization must keep an owner'); END`,
		`CREATE TRIGGER keep_owner_on_update BEFORE UPDATE OF role ON memberships
            WHEN NEW.role<>'owner' AND `+lastOwner+`
            BEGIN SELECT RAISE(ABORT,'An organization must keep an owner'); END`,
		`CREATE TRIGGER revoke_invites AFTER UPDATE OF role ON memberships
            WHEN NEW.role='member' AND OLD.role<>'member'
            BEGIN DELETE FROM invitations WHERE inviter_id=OLD.id AND organization_id=OLD.organization_id; END`,
	)
}
