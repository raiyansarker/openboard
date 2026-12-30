package migrations

import (
	"context"
	"go.laravel.com/db"
)

func createWorkspace(ctx context.Context) error {
	for _, statement := range []string{
		`CREATE TABLE organizations (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), name text NOT NULL)`,
		`CREATE TABLE memberships (
   user_id bigint REFERENCES users ON DELETE CASCADE,
   organization_id uuid REFERENCES organizations ON DELETE CASCADE,
   role text NOT NULL CHECK (role IN ('owner','admin','member')),
   active boolean NOT NULL DEFAULT false,
   PRIMARY KEY (user_id,organization_id))`,
		`CREATE UNIQUE INDEX active_workspace ON memberships(user_id) WHERE active`,
		`CREATE TABLE boards (
   id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
   organization_id uuid NOT NULL REFERENCES organizations ON DELETE CASCADE,
   title text NOT NULL, revision bigint NOT NULL DEFAULT 0,
   pattern text NOT NULL DEFAULT 'dots', tone text NOT NULL DEFAULT 'paper',
   created_at bigint NOT NULL, updated_at bigint NOT NULL)`,
		`CREATE INDEX directory ON boards(organization_id,updated_at DESC,id DESC)`,
		`CREATE TABLE lists (
   id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
   board_id uuid NOT NULL REFERENCES boards ON DELETE CASCADE,
   title text NOT NULL, color text NOT NULL, icon text NOT NULL,
   position text COLLATE "C" NOT NULL, UNIQUE(board_id,position), UNIQUE(board_id,id))`,
		`CREATE TABLE cards (
   id uuid PRIMARY KEY DEFAULT gen_random_uuid(), board_id uuid NOT NULL, list_id uuid NOT NULL,
   FOREIGN KEY(board_id,list_id) REFERENCES lists(board_id,id) ON DELETE CASCADE,
   title text NOT NULL, position text COLLATE "C" NOT NULL,
   version bigint NOT NULL DEFAULT 1, UNIQUE(list_id,position))`,
		`CREATE TABLE board_events (
   board_id uuid REFERENCES boards ON DELETE CASCADE,
   revision bigint NOT NULL, payload jsonb NOT NULL, PRIMARY KEY(board_id,revision))`,
	} {
		if _, err := db.Exec(ctx, statement); err != nil {
			return err
		}
	}
	return nil
}
