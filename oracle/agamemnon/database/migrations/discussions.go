package migrations

import "context"

func cardDiscussions(ctx context.Context) error {
	return statements(ctx,
		`ALTER TABLE cards ADD COLUMN comment_count INTEGER NOT NULL DEFAULT 0 CHECK(comment_count>=0)`,
		`ALTER TABLE cards ADD COLUMN comments_revision INTEGER NOT NULL DEFAULT 0`,
		`CREATE TABLE comments (
            `+primaryID+`,
            card_id TEXT NOT NULL REFERENCES cards(id) ON DELETE CASCADE,
            member_id TEXT REFERENCES memberships(id) ON DELETE SET NULL,
            author TEXT NOT NULL,
            parent_id TEXT REFERENCES comments(id) ON DELETE SET NULL,
            body TEXT NOT NULL CHECK(json_valid(body) AND json_type(body)='object'),
            revision INTEGER NOT NULL,
            created_at INTEGER NOT NULL,
            UNIQUE(card_id,revision)
        )`,
		`CREATE INDEX replies ON comments(parent_id)`,
		`CREATE INDEX authored_comments ON comments(member_id)`,
		`CREATE TRIGGER same_card_thread BEFORE INSERT ON comments
            WHEN NEW.parent_id IS NOT NULL AND NOT EXISTS (
                SELECT 1 FROM comments WHERE id=NEW.parent_id AND card_id=NEW.card_id AND parent_id IS NULL
            ) BEGIN SELECT RAISE(ABORT,'Invalid comment thread'); END`,
		`CREATE TABLE comment_reactions (
            `+primaryID+`,
            comment_id TEXT NOT NULL REFERENCES comments(id) ON DELETE CASCADE,
            member_id TEXT NOT NULL REFERENCES memberships(id) ON DELETE CASCADE,
            author TEXT NOT NULL,
            emoji TEXT NOT NULL CHECK(emoji IN ('👍','❤️','🎉','👀')),
            UNIQUE(comment_id,member_id)
        )`,
		`CREATE INDEX reactions_by_member ON comment_reactions(member_id)`,
		// A departing member can have both assignments and discussions.
		// Invalidate each affected board once and preserve authored comments.
		`DROP TRIGGER release_assignments`,
		`CREATE TRIGGER release_membership BEFORE DELETE ON memberships BEGIN
            UPDATE boards SET revision=revision+1,updated_at=CAST(unixepoch('subsec')*1000 AS INTEGER)
            WHERE assignee_id=OLD.id OR id IN (
                SELECT board_id FROM cards WHERE assignee_id=OLD.id OR id IN (
                    SELECT card_id FROM comments WHERE member_id=OLD.id
                    UNION SELECT c.card_id FROM comments c JOIN comment_reactions r ON c.id=r.comment_id WHERE r.member_id=OLD.id
                )
            );
            UPDATE cards SET version=version+1 WHERE assignee_id=OLD.id;
            UPDATE cards SET comments_revision=(SELECT revision FROM boards WHERE id=cards.board_id)
            WHERE id IN (
                SELECT card_id FROM comments WHERE member_id=OLD.id
                UNION SELECT c.card_id FROM comments c JOIN comment_reactions r ON c.id=r.comment_id WHERE r.member_id=OLD.id
            );
        END`,
	)
}
