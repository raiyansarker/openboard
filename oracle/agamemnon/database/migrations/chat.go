package migrations

import "context"

func boardChat(ctx context.Context) error {
	return statements(ctx, `CREATE TABLE board_chat (
  `+primaryID+`,
  board_id TEXT NOT NULL REFERENCES boards(id) ON DELETE CASCADE,
  sequence INTEGER NOT NULL,
  member_id TEXT NOT NULL,
  name TEXT NOT NULL,
  text TEXT NOT NULL,
  mentions TEXT NOT NULL CHECK(json_valid(mentions)),
  at INTEGER NOT NULL,
  UNIQUE(board_id,sequence)
 )`)
}
