package migrations

import "context"

func cardArchive(ctx context.Context) error {
	return statements(ctx,
		"ALTER TABLE cards ADD COLUMN completed_at INTEGER",
		"ALTER TABLE cards ADD COLUMN archived_at INTEGER CHECK(archived_at IS NULL OR completed=1)")
}

// An individual archive preserves whether the card was open or completed.
// Replace the constrained column while retaining existing archive timestamps.
func individualArchive(ctx context.Context) error {
	return statements(ctx,
		"ALTER TABLE cards RENAME COLUMN archived_at TO completed_archive_at",
		"ALTER TABLE cards ADD COLUMN archived_at INTEGER",
		"UPDATE cards SET archived_at=completed_archive_at WHERE completed_archive_at IS NOT NULL",
		"ALTER TABLE cards DROP COLUMN completed_archive_at")
}
