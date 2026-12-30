package migrations

import "context"

// The report owns the dependency. Removing a report releases the task.
// Deleting the prerequisite leaves the discussion itself intact.
func agentBlockers(ctx context.Context) error {
	return statements(ctx,
		`ALTER TABLE comments ADD COLUMN blocker_id TEXT REFERENCES cards(id) ON DELETE SET NULL`,
		`CREATE UNIQUE INDEX reported_blockers ON comments(card_id,blocker_id) WHERE blocker_id IS NOT NULL`,
		`CREATE INDEX incoming_blockers ON comments(blocker_id) WHERE blocker_id IS NOT NULL`)
}
