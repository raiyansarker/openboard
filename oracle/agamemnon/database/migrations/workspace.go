package migrations

import "context"

func createWorkspace(ctx context.Context) error {
	return statements(ctx,
		`CREATE TABLE boards (
            `+primaryID+`,
            organization_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
            title TEXT NOT NULL,
            revision INTEGER NOT NULL DEFAULT 0,
            pattern TEXT NOT NULL DEFAULT 'dots',
            tone TEXT NOT NULL DEFAULT 'paper',
            created_at INTEGER NOT NULL,
            updated_at INTEGER NOT NULL
        )`,
		`CREATE INDEX directory ON boards(organization_id,updated_at DESC,id DESC)`,
		`CREATE TABLE lists (
            `+primaryID+`,
            board_id TEXT NOT NULL REFERENCES boards(id) ON DELETE CASCADE,
            title TEXT NOT NULL,
            color TEXT NOT NULL,
            icon TEXT NOT NULL,
            position TEXT COLLATE BINARY NOT NULL,
            UNIQUE(board_id,position), UNIQUE(board_id,id)
        )`,
		`CREATE TABLE cards (
            `+primaryID+`,
            board_id TEXT NOT NULL,
            list_id TEXT NOT NULL,
            title TEXT NOT NULL,
            position TEXT COLLATE BINARY NOT NULL,
            version INTEGER NOT NULL DEFAULT 1,
            FOREIGN KEY(board_id,list_id) REFERENCES lists(board_id,id) ON DELETE CASCADE,
            UNIQUE(list_id,position)
        )`,
		`CREATE INDEX board_cards ON cards(board_id,list_id,position)`,
		`CREATE TABLE board_events (
            `+primaryID+`,
            board_id TEXT NOT NULL REFERENCES boards(id) ON DELETE CASCADE,
            revision INTEGER NOT NULL,
            payload TEXT NOT NULL CHECK(json_valid(payload)),
            UNIQUE(board_id,revision)
        )`,
	)
}
