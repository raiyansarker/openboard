// Package workspace selects the same active membership for HTTP and live requests.
package workspace

import (
	"context"

	"app/models"

	"go.laravel.com/db"
	"go.laravel.com/web"
)

// Memberships have their own IDs so leaving and rejoining never restores a
// previous membership's ownership or invitations. No selection means the
// earliest surviving membership, including after a removal in another tab.
const Current = `SELECT m.id, m.organization_id, m.role, m.user_id, s.last_activity
  FROM sessions s JOIN memberships m ON m.user_id=s.user_id
  WHERE s.id=? AND s.user_id=?
  ORDER BY (m.id=s.active_membership_id) DESC, m.joined_at, m.id
  LIMIT 1`

// Activate must run in the transaction that grants or checks the membership.
func Activate(ctx context.Context, r *web.Request, orgID string) error {
	_, err := db.SelectOne[string](ctx, `UPDATE sessions AS s SET active_membership_id=m.id
		FROM memberships AS m
		WHERE s.id=? AND s.user_id=? AND m.user_id=s.user_id AND m.organization_id=?
		RETURNING active_membership_id`, r.Session().ID(), models.CurrentUser(r).ID, orgID)
	return err
}
