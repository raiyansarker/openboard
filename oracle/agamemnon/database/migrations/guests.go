package migrations

import "context"

func guestAccess(ctx context.Context) error {
	return statements(ctx,
		`CREATE TABLE board_guests (
            `+primaryID+`,
            board_id TEXT NOT NULL REFERENCES boards(id) ON DELETE CASCADE,
            email TEXT NOT NULL CHECK(email=lower(email)),
            role TEXT NOT NULL CHECK(role IN ('viewer','editor')),
            inviter_id TEXT REFERENCES memberships(id) ON DELETE SET NULL,
            user_id TEXT REFERENCES users(id) ON DELETE CASCADE,
            expires_at INTEGER NOT NULL,
            UNIQUE(board_id,email)
        )`,
		`CREATE INDEX guests_by_email ON board_guests(email,expires_at)`,
		`CREATE INDEX guests_by_user ON board_guests(user_id)`,
		`CREATE INDEX guests_by_inviter ON board_guests(inviter_id)`,
		`CREATE TRIGGER revoke_pending_guest_offers AFTER UPDATE OF role ON memberships
            WHEN NEW.role='member' AND OLD.role<>'member'
            BEGIN DELETE FROM board_guests WHERE inviter_id=OLD.id AND user_id IS NULL; END`,
		`CREATE TRIGGER revoke_departing_guest_offers BEFORE DELETE ON memberships
            BEGIN DELETE FROM board_guests WHERE inviter_id=OLD.id AND user_id IS NULL; END`,
		// Joining a team supersedes all guest invitations, including any
		// accepted grant. They must not revive when the person later leaves.
		`CREATE TRIGGER retire_guest_access AFTER INSERT ON memberships BEGIN
            DELETE FROM board_guests WHERE board_id IN (SELECT id FROM boards WHERE organization_id=NEW.organization_id)
            AND (user_id=NEW.user_id OR email=(SELECT lower(email) FROM users WHERE id=NEW.user_id));
        END`,
		`CREATE TRIGGER retire_changed_email AFTER UPDATE OF email ON users
            WHEN lower(OLD.email)<>lower(NEW.email) BEGIN
                DELETE FROM board_guests WHERE user_id=OLD.id OR (email=lower(NEW.email) AND board_id IN (
                    SELECT b.id FROM boards b JOIN memberships m ON m.organization_id=b.organization_id WHERE m.user_id=OLD.id
                ));
        END`,
	)
}
