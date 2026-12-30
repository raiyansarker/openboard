package migrations

import "context"

// Keeps an assignment when its member leaves. A card or a board still names the
// membership it was given to, and the roster resolves an id it no longer finds
// to "Former member", so an owner can see the work a departure left behind and
// reassign it deliberately instead of losing the history.
//
// The foreign key is what used to clear the column, and SQLite cannot drop a
// constraint, so both tables are rebuilt around the same rows. A board revision
// still moves so open tabs refetch, but a card's version does not: its content
// did not change, so an editor holding the old version is not stale.
func formerAssignments(ctx context.Context) error {
	return statements(ctx,
		// Renaming a table makes SQLite re-read every trigger, and a trigger
		// that names the table being rebuilt fails while it is absent. These
		// three name `boards` or `cards`, so they step aside and return below.
		`DROP TRIGGER IF EXISTS release_membership`,
		`DROP TRIGGER IF EXISTS retire_guest_access`,
		`DROP TRIGGER IF EXISTS retire_changed_email`,
		// The rebuild does not change any reference, only which constraint
		// enforces it, so the checks can wait for the commit.
		`PRAGMA defer_foreign_keys=ON`,
		`CREATE TABLE cards_next (
            id TEXT NOT NULL PRIMARY KEY CHECK(
                length(id)=26 AND substr(id,1,1) GLOB '[0-7]'
                AND id NOT GLOB '*[^0123456789abcdefghjkmnpqrstvwxyz]*'
            ),
            board_id TEXT NOT NULL,
            list_id TEXT NOT NULL,
            title TEXT NOT NULL,
            position TEXT COLLATE BINARY NOT NULL,
            version INTEGER NOT NULL DEFAULT 1,
            description TEXT NOT NULL DEFAULT '',
            labels TEXT NOT NULL DEFAULT '[]'
                CHECK(json_valid(labels) AND json_type(labels)='array' AND json_array_length(labels)<=6),
            checklist TEXT NOT NULL DEFAULT '[]'
                CHECK(json_valid(checklist) AND json_type(checklist)='array' AND json_array_length(checklist)<=50),
            completed INTEGER NOT NULL DEFAULT 0 CHECK(completed IN (0,1)),
            due_date TEXT,
            cover TEXT,
            assignee_id TEXT,
            description_doc TEXT CHECK(description_doc IS NULL OR (json_valid(description_doc) AND json_type(description_doc)='object')),
            comment_count INTEGER NOT NULL DEFAULT 0 CHECK(comment_count>=0),
            comments_revision INTEGER NOT NULL DEFAULT 0,
            photo_cover TEXT,
            FOREIGN KEY(board_id,list_id) REFERENCES lists(board_id,id) ON DELETE CASCADE,
            UNIQUE(list_id,position)
        )`,
		`INSERT INTO cards_next(id,board_id,list_id,title,position,version,description,labels,checklist,
            completed,due_date,cover,assignee_id,description_doc,comment_count,comments_revision,photo_cover)
            SELECT id,board_id,list_id,title,position,version,description,labels,checklist,
            completed,due_date,cover,assignee_id,description_doc,comment_count,comments_revision,photo_cover FROM cards`,
		`DROP TABLE cards`,
		`ALTER TABLE cards_next RENAME TO cards`,
		`CREATE INDEX board_cards ON cards(board_id,list_id,position)`,
		`CREATE INDEX cards_by_assignee ON cards(assignee_id,completed,due_date)`,
		`CREATE TABLE boards_next (
            id TEXT NOT NULL PRIMARY KEY CHECK(
                length(id)=26 AND substr(id,1,1) GLOB '[0-7]'
                AND id NOT GLOB '*[^0123456789abcdefghjkmnpqrstvwxyz]*'
            ),
            organization_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
            title TEXT NOT NULL,
            revision INTEGER NOT NULL DEFAULT 0,
            pattern TEXT NOT NULL DEFAULT 'dots',
            tone TEXT NOT NULL DEFAULT 'paper',
            created_at INTEGER NOT NULL,
            updated_at INTEGER NOT NULL,
            assignee_id TEXT,
            cover TEXT,
            public_key TEXT,
            published INTEGER GENERATED ALWAYS AS (public_key IS NOT NULL) VIRTUAL,
            cover_version INTEGER
        )`,
		`INSERT INTO boards_next(id,organization_id,title,revision,pattern,tone,created_at,updated_at,
            assignee_id,cover,public_key,cover_version)
            SELECT id,organization_id,title,revision,pattern,tone,created_at,updated_at,
            assignee_id,cover,public_key,cover_version FROM boards`,
		`DROP TABLE boards`,
		`ALTER TABLE boards_next RENAME TO boards`,
		`CREATE INDEX directory ON boards(organization_id,updated_at DESC,id DESC)`,
		`CREATE INDEX boards_by_assignee ON boards(assignee_id)`,
		`CREATE UNIQUE INDEX published_boards ON boards(public_key) WHERE public_key IS NOT NULL`,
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
		// A departure can leave assignments and discussions behind. Each affected
		// board moves once so subscribers refetch, and every thread keeps its
		// place in the log, but the cards themselves keep their version.
		`CREATE TRIGGER release_membership BEFORE DELETE ON memberships BEGIN
            UPDATE boards SET revision=revision+1,updated_at=CAST(unixepoch('subsec')*1000 AS INTEGER)
            WHERE assignee_id=OLD.id OR id IN (
                SELECT board_id FROM cards WHERE assignee_id=OLD.id OR id IN (
                    SELECT card_id FROM comments WHERE member_id=OLD.id
                    UNION SELECT c.card_id FROM comments c JOIN comment_reactions r ON c.id=r.comment_id WHERE r.member_id=OLD.id
                )
            );
            UPDATE cards SET comments_revision=(SELECT revision FROM boards WHERE id=cards.board_id)
            WHERE id IN (
                SELECT card_id FROM comments WHERE member_id=OLD.id
                UNION SELECT c.card_id FROM comments c JOIN comment_reactions r ON c.id=r.comment_id WHERE r.member_id=OLD.id
            );
        END`,
	)
}
