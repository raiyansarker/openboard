package migrations

import "context"

func cardAssignees(ctx context.Context) error {
	return statements(ctx,
		"ALTER TABLE cards ADD COLUMN assignee_ids TEXT NOT NULL DEFAULT '[]' CHECK(json_type(assignee_ids)='array')",
		"UPDATE cards SET assignee_ids=json_array(assignee_id) WHERE assignee_id IS NOT NULL",
		"DROP TRIGGER release_membership",
		`CREATE TRIGGER release_membership BEFORE DELETE ON memberships BEGIN
            UPDATE boards SET revision=revision+1,updated_at=CAST(unixepoch('subsec')*1000 AS INTEGER)
            WHERE assignee_id=OLD.id OR id IN (
                SELECT board_id FROM cards WHERE OLD.id IN (SELECT value FROM json_each(cards.assignee_ids)) OR id IN (
                    SELECT card_id FROM comments WHERE member_id=OLD.id
                    UNION SELECT c.card_id FROM comments c JOIN comment_reactions r ON c.id=r.comment_id WHERE r.member_id=OLD.id
                )
            );
            UPDATE cards SET comments_revision=(SELECT revision FROM boards WHERE id=cards.board_id)
            WHERE id IN (
                SELECT card_id FROM comments WHERE member_id=OLD.id
                UNION SELECT c.card_id FROM comments c JOIN comment_reactions r ON c.id=r.comment_id WHERE r.member_id=OLD.id
            );
        END`)
}
