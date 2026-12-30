package boards

import (
	"context"

	"app/models"
	"app/policies"
	"app/services"
	"go.laravel.com/auth"
	"go.laravel.com/date"
	"go.laravel.com/db"
	"go.laravel.com/web"
)

// Guest access follows the verified account, independently of its current
// workspace. Recheck the session and address on the same connection as the write.
const recipient = ` FROM board_guests g JOIN users u ON lower(u.email)=g.email
 JOIN sessions s ON s.user_id=u.id
 JOIN boards b ON b.id=g.board_id JOIN organizations o ON o.id=b.organization_id
 LEFT JOIN memberships inviter ON inviter.id=g.inviter_id
 LEFT JOIN users sender ON sender.id=inviter.user_id
 WHERE s.id=? AND u.id=? AND u.email_verified_at IS NOT NULL AND
 (g.user_id=u.id OR (g.user_id IS NULL AND g.expires_at>?))`

type received struct {
	ID           string           `json:"id"`
	Title        string           `json:"title"`
	Organization string           `json:"organization"`
	Role         models.GuestRole `json:"role"`
	Accepted     bool             `json:"accepted"`
}

func Received(r *web.Request) *web.Response {
	offers, err := db.Select[received](r, `SELECT g.id,b.title,o.name AS organization,g.role,g.user_id IS NOT NULL AS accepted`+recipient+` ORDER BY accepted,o.name,b.title,g.id`, r.Session().ID(), models.CurrentUser(r).ID, date.Now(r).UnixMilli())
	return result(offers, err)
}

func offer(ctx context.Context, r *web.Request) (models.BoardGuest, error) {
	grant, err := db.SelectOne[models.BoardGuest](ctx, "SELECT g.*"+recipient+" AND g.id=?", r.Session().ID(), models.CurrentUser(r).ID, date.Now(ctx).UnixMilli(), r.PathValue("guest"))
	if err != nil {
		return grant, err
	}
	return grant, auth.Authorize(ctx, policies.ReviewGuestOffer(grant))
}

func grantedBoard(ctx context.Context, grant models.BoardGuest) (Board, error) {
	if err := auth.Authorize(ctx, policies.ViewGuestBoard(grant, grant.BoardID)); err != nil {
		return Board{}, err
	}
	return db.SelectOne[Board](ctx, "SELECT * FROM boards WHERE id=?", grant.BoardID)
}

func guestBoard(ctx context.Context, r *web.Request) (Board, error) {
	grant, err := offer(ctx, r)
	if err != nil {
		return Board{}, err
	}
	return grantedBoard(ctx, grant)
}

func GuestComments(r *web.Request) *web.Response {
	return sharedRead(r, guestBoard, sharedComments)
}

func Guest(r *web.Request) *web.Response {
	var view map[string]any
	err := db.Transaction(r, func(ctx context.Context) error {
		grant, err := offer(ctx, r)
		if err != nil {
			return err
		}
		if grant.UserID == nil {
			row, err := db.SelectOne[struct{ Title, Organization, InvitedBy string }](ctx, `SELECT b.title,o.name AS organization,sender.name AS invited_by`+recipient+` AND g.id=?`, r.Session().ID(), models.CurrentUser(r).ID, date.Now(ctx).UnixMilli(), grant.ID)
			if err != nil {
				return err
			}
			view = map[string]any{"kind": "pending", "organization": row.Organization, "title": row.Title, "invitedBy": row.InvitedBy, "role": grant.Role, "expiresAt": grant.ExpiresAt}
			return nil
		}
		board, err := grantedBoard(ctx, grant)
		if err != nil {
			return err
		}
		snapshot, err := sharedSnapshot(ctx, r, board)
		view = map[string]any{"kind": "accepted", "role": grant.Role, "snapshot": snapshot}
		return err
	})
	return result(view, err).WithHeader("X-Robots-Tag", "noindex, nofollow").WithHeader("Referrer-Policy", "no-referrer")
}

type guestRequest struct {
	action  string
	role    models.GuestRole
	command command
}

func (g *guestRequest) parse(input object) bool {
	if !input.read("type", &g.action) {
		return false
	}
	switch g.action {
	case "accept":
		return input.read("role", &g.role) && g.role.Valid() && len(input) == 0
	case "decline":
		return len(input) == 0
	case "edit":
		var fields object
		return input.read("command", &fields) && len(input) == 0 && g.command.parse(fields)
	}
	return false
}

func Respond(r *web.Request) *web.Response {
	var input object
	if failure := body(r, &input); failure != nil {
		return failure
	}
	var response guestRequest
	if !response.parse(input) {
		return problem(400, "Invalid response to this board invitation.")
	}
	response.command.inboxes = inboxes{}
	var edited string
	err := db.Transaction(r, func(ctx context.Context) error {
		grant, err := offer(ctx, r)
		if err != nil {
			return err
		}
		if response.action == "edit" {
			board, err := grantedBoard(ctx, grant)
			if err != nil {
				return err
			}
			edited = board.ID
			_, err = apply(ctx, board, response.command, &grant)
			return err
		}
		if grant.UserID != nil {
			return web.Errorf(409, "This invitation has already been accepted.")
		}
		if response.action == "decline" {
			_, err = db.Exec(ctx, "DELETE FROM board_guests WHERE id=? AND user_id IS NULL", grant.ID)
			return err
		}
		if grant.Role != response.role {
			return web.Errorf(409, "The invitation has changed. Refresh to review the new role.")
		}
		_, err = db.SelectOne[string](ctx, `UPDATE board_guests SET user_id=? WHERE id=? AND user_id IS NULL AND role=? AND expires_at>? RETURNING id`, models.CurrentUser(r).ID, grant.ID, response.role, date.Now(ctx).UnixMilli())
		return err
	})
	if err == nil && edited != "" {
		services.From(r).Live.Notify(edited)
		response.command.inboxes.notify(services.From(r).Live)
	}
	return result(map[string]bool{"ok": true}, err)
}
