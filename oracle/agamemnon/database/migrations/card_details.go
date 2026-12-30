package migrations

import "context"

func cardDetails(ctx context.Context) error {
	return statements(ctx,
		`ALTER TABLE cards ADD COLUMN description TEXT NOT NULL DEFAULT ''`,
		`ALTER TABLE cards ADD COLUMN labels TEXT NOT NULL DEFAULT '[]'
            CHECK(json_valid(labels) AND json_type(labels)='array' AND json_array_length(labels)<=6)`,
		`ALTER TABLE cards ADD COLUMN checklist TEXT NOT NULL DEFAULT '[]'
            CHECK(json_valid(checklist) AND json_type(checklist)='array' AND json_array_length(checklist)<=50)`,
		`ALTER TABLE cards ADD COLUMN completed INTEGER NOT NULL DEFAULT 0 CHECK(completed IN (0,1))`,
		`ALTER TABLE cards ADD COLUMN due_date TEXT`,
		`ALTER TABLE cards ADD COLUMN cover TEXT`,
		`ALTER TABLE cards ADD COLUMN assignee_id TEXT REFERENCES memberships(id) ON DELETE SET NULL`,
		`ALTER TABLE boards ADD COLUMN assignee_id TEXT REFERENCES memberships(id) ON DELETE SET NULL`,
		`ALTER TABLE boards ADD COLUMN cover TEXT`,
		`CREATE INDEX cards_by_assignee ON cards(assignee_id,completed,due_date)`,
		`CREATE INDEX boards_by_assignee ON boards(assignee_id)`,
		// A departure may clear many cards in a single transaction. A gap
		// in the replay log tells subscribers to fetch the new snapshot.
		`CREATE TRIGGER release_assignments BEFORE DELETE ON memberships BEGIN
            UPDATE boards SET revision=revision+1,updated_at=CAST(unixepoch('subsec')*1000 AS INTEGER)
            WHERE assignee_id=OLD.id OR id IN (SELECT board_id FROM cards WHERE assignee_id=OLD.id);
            UPDATE cards SET version=version+1 WHERE assignee_id=OLD.id;
        END`,
	)
}
