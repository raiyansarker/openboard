package migrations

import "context"

// Keeps uploaded images on a storage disk instead of in the database. A row
// names the object's key and the URL the browser loads it from, so media
// travels from the bucket to the browser and never through the API process.
//
// SQLite cannot relax a NOT NULL constraint, so both tables are rebuilt around
// the same rows. Rows written before this migration keep their bytes and are
// copied to the disk by `media:upload`; the read path serves whichever of the
// two a row has.
func mediaDisk(ctx context.Context) error {
	return statements(ctx,
		// The rebuild drops the trigger and indexes that live on the table.
		`DROP TRIGGER IF EXISTS same_card_photo`,
		`PRAGMA defer_foreign_keys=ON`,
		`CREATE TABLE photos_next (
            `+primaryID+`,
            card_id TEXT NOT NULL REFERENCES cards(id) ON DELETE CASCADE,
            comment_id TEXT REFERENCES comments(id) ON DELETE CASCADE,
            mime TEXT NOT NULL CHECK(mime IN ('image/png','image/webp','image/jpeg')),
            data BLOB CHECK(data IS NULL OR length(data) BETWEEN 1 AND 524288),
            key TEXT,
            url TEXT,
            CHECK(data IS NOT NULL OR key IS NOT NULL)
        )`,
		`INSERT INTO photos_next(id,card_id,comment_id,mime,data) SELECT id,card_id,comment_id,mime,data FROM photos`,
		`DROP TABLE photos`,
		`ALTER TABLE photos_next RENAME TO photos`,
		`CREATE INDEX card_photos ON photos(card_id,comment_id)`,
		`CREATE INDEX comment_photos ON photos(comment_id)`,
		`CREATE INDEX photos_by_key ON photos(key) WHERE key IS NOT NULL`,
		`CREATE TRIGGER same_card_photo BEFORE INSERT ON photos
            WHEN NEW.comment_id IS NOT NULL AND NOT EXISTS (
                SELECT id FROM comments WHERE id=NEW.comment_id AND card_id=NEW.card_id
            ) BEGIN SELECT RAISE(ABORT,'Incorrect photo parent'); END`,
		`CREATE TABLE board_covers_next (
            `+primaryID+`,
            board_id TEXT NOT NULL UNIQUE REFERENCES boards(id) ON DELETE CASCADE,
            mime TEXT NOT NULL CHECK(mime IN ('image/png','image/webp','image/jpeg')),
            data BLOB CHECK(data IS NULL OR length(data) BETWEEN 1 AND 524288),
            key TEXT,
            url TEXT,
            CHECK(data IS NOT NULL OR key IS NOT NULL)
        )`,
		`INSERT INTO board_covers_next(id,board_id,mime,data) SELECT id,board_id,mime,data FROM board_covers`,
		`DROP TABLE board_covers`,
		`ALTER TABLE board_covers_next RENAME TO board_covers`,
	)
}
