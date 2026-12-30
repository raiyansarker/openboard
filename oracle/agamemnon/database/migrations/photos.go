package migrations

import "context"

func boardPhotos(ctx context.Context) error {
	const image = `mime TEXT NOT NULL CHECK(mime IN ('image/png','image/webp','image/jpeg')), data BLOB NOT NULL CHECK(length(data) BETWEEN 1 AND 524288)`
	return statements(ctx,
		`ALTER TABLE boards ADD COLUMN cover_version INTEGER`,
		`ALTER TABLE cards ADD COLUMN photo_cover TEXT`,
		`CREATE TABLE board_covers (
   `+primaryID+`,
   board_id TEXT NOT NULL UNIQUE REFERENCES boards(id) ON DELETE CASCADE,
   `+image+`
  )`,
		`CREATE TABLE photos (
   `+primaryID+`,
   card_id TEXT NOT NULL REFERENCES cards(id) ON DELETE CASCADE,
   comment_id TEXT REFERENCES comments(id) ON DELETE CASCADE,
   `+image+`
  )`,
		`CREATE INDEX card_photos ON photos(card_id,comment_id)`,
		`CREATE INDEX comment_photos ON photos(comment_id)`,
		`CREATE TRIGGER same_card_photo BEFORE INSERT ON photos
   WHEN NEW.comment_id IS NOT NULL AND NOT EXISTS (
    SELECT id FROM comments WHERE id=NEW.comment_id AND card_id=NEW.card_id
   ) BEGIN SELECT RAISE(ABORT,'Incorrect photo parent'); END`,
	)
}
