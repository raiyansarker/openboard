// Package workspace selects the same active membership for HTTP and live requests.
package workspace

import (
	"context"

	"app/models"

	"go.laravel.com/db"
	"go.laravel.com/web"
)

// Chosen is the key the selected membership lives under in the session. It used
// to be a column on the sessions table, which the cookie session driver has no
// row to write: the browser carries the choice instead.
const Chosen = "workspace"

// Active returns the membership the browser selected, or an empty string when
// it has not selected one yet.
func Active(r *web.Request) string {
	member, _ := r.Session().Get(Chosen).(string)
	return member
}

// Memberships have their own IDs so leaving and rejoining never restores a
// previous membership's ownership or invitations. No selection means the
// earliest surviving membership, including after a removal in another tab.
//
// Two arguments: the user, then the selected membership.
const Current = `SELECT m.id, m.organization_id, m.role, m.user_id
  FROM memberships m
  WHERE m.user_id=?
  ORDER BY (m.id=?) DESC, m.joined_at, m.id
  LIMIT 1`

// Activate records the selected membership in the session. It must run in the
// transaction that checks the membership still exists, so a removal in another
// tab cannot be recorded as a choice.
func Activate(ctx context.Context, r *web.Request, orgID string) error {
	member, err := db.SelectOne[string](ctx,
		`SELECT id FROM memberships WHERE user_id=? AND organization_id=?`,
		models.CurrentUser(r).ID, orgID)
	if err != nil {
		return err
	}
	r.Session().Put(Chosen, member)
	// A socket leased for another membership must not keep streaming a board
	// from the organization this session just left. The session row could not
	// be updated without the trigger that did this, so it happens here, in the
	// same transaction, and the caller wakes the rooms after committing.
	_, err = db.Exec(ctx,
		`DELETE FROM board_connections WHERE session_id=? AND member_id IS NOT ?`,
		r.Session().ID(), member)
	return err
}
