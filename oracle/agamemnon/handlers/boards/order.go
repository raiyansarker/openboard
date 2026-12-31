package boards

import (
	"context"

	"go.laravel.com/db"
	"go.laravel.com/web"
	"roci.dev/fracdex"
)

// All callers run in an immediate SQLite transaction. A position is relative to the
// current neighbors, so concurrent insertions never renumber other items.
func position(ctx context.Context, board, list, moving, before string) (string, error) {
	from := " FROM lists WHERE board_id=?"
	args := []any{board}
	if list != "" {
		from = " FROM cards WHERE board_id=? AND list_id=?"
		args = append(args, list)
	}
	if moving != "" {
		from += " AND id<>?"
		args = append(args, moving)
	}
	right := ""
	if before != "" {
		// Archived cards keep their ranks for restoration, but cannot be
		// the visible destination of a move.
		target := from
		if list != "" {
			target += " AND archived_at IS NULL"
		}
		var err error
		right, err = db.SelectOne[string](ctx, "SELECT coalesce((SELECT position"+target+" AND id=?),'')", append(args, before)...)
		if err != nil {
			return "", err
		}
		if right == "" {
			return "", web.Errorf(409, "The destination changed. Choose a new position.")
		}
		from += " AND position<?"
		args = append(args, right)
	}
	left, err := db.SelectOne[string](ctx, "SELECT coalesce((SELECT position"+from+" ORDER BY position DESC LIMIT 1),'')", args...)
	if err != nil {
		return "", err
	}
	return fracdex.KeyBetween(left, right)
}
