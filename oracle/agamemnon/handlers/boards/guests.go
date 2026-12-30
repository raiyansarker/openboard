package boards

import (
	"context"
	"strings"
	"time"

	"app/models"
	"app/policies"
	"go.laravel.com/auth"
	"go.laravel.com/date"
	"go.laravel.com/db"
	"go.laravel.com/str"
	"go.laravel.com/validation"
	"go.laravel.com/validation/rule"
	"go.laravel.com/web"
)

type guestChange struct {
	Action string
	ID     string
	Email  string
	Role   models.GuestRole
}

func (input *guestChange) parse(data object) bool {
	if !data.read("type", &input.Action) {
		return false
	}
	switch input.Action {
	case "invite":
		if !data.read("email", &input.Email) || !data.read("role", &input.Role) || !input.Role.Valid() {
			return false
		}
		input.Email = strings.ToLower(strings.TrimSpace(input.Email))
	case "role":
		if !data.id("id", &input.ID) || !data.read("role", &input.Role) || !input.Role.Valid() {
			return false
		}
	case "revoke", "resend":
		if !data.id("id", &input.ID) {
			return false
		}
	default:
		return false
	}
	return len(data) == 0
}

func managedBoard(ctx context.Context, r *web.Request) (Board, error) {
	board, err := scoped(ctx, r)
	if err != nil {
		return Board{}, err
	}
	return board, auth.Authorize(ctx, policies.ManageSharing(board.actor(), board.OrganizationID))
}

func Guests(r *web.Request) *web.Response {
	var guests []models.BoardGuest
	err := db.Transaction(r, func(ctx context.Context) error {
		board, err := managedBoard(ctx, r)
		if err != nil {
			return err
		}
		guests, err = db.Select[models.BoardGuest](ctx, `SELECT id,email,role,expires_at,user_id IS NOT NULL AS accepted
            FROM board_guests WHERE board_id=? AND (user_id IS NOT NULL OR expires_at>?) ORDER BY email`, board.ID, date.Now(ctx).UnixMilli())
		return err
	})
	return result(map[string]any{"guests": guests, "mailEnabled": false}, err)
}

func ManageGuests(r *web.Request) *web.Response {
	var data object
	if failure := limitedBody(r, &data, 2048); failure != nil {
		return failure
	}
	var input guestChange
	if !input.parse(data) {
		return problem(400, "Invalid guest request.")
	}
	err := db.Transaction(r, func(ctx context.Context) error {
		board, err := managedBoard(ctx, r)
		if err != nil {
			return err
		}
		now := date.Now(ctx).UnixMilli()
		switch input.Action {
		case "invite":
			if err := auth.Authorize(ctx, policies.InviteGuest(board.actor(), board.OrganizationID, input.Role)); err != nil {
				return err
			}
			return input.invite(ctx, board)
		case "revoke":
			_, err = db.SelectOne[string](ctx, `DELETE FROM board_guests WHERE id=? AND board_id=? RETURNING id`, input.ID, board.ID)
		case "role":
			_, err = db.SelectOne[string](ctx, `UPDATE board_guests SET role=? WHERE id=? AND board_id=?
                AND (user_id IS NOT NULL OR expires_at>?) RETURNING id`, input.Role, input.ID, board.ID, now)
		case "resend":
			return web.Errorf(503, "Email delivery is disabled. Share the invitation link directly.")
		}
		return err
	})
	if err != nil {
		return result(nil, err)
	}
	if input.Action == "invite" {
		return web.JSON(map[string]string{"id": input.ID, "mail": "disabled"}).WithStatus(201)
	}
	return web.JSON(map[string]bool{"ok": true})
}

func (input *guestChange) invite(ctx context.Context, board Board) error {
	failed, err := validation.Validate(ctx, input, rule.Field(&input.Email, rule.Required, rule.Max(254), rule.Email))
	if err != nil {
		return err
	}
	if len(failed) > 0 {
		return web.Errorf(400, "Enter a valid email address.")
	}
	member, err := db.SelectOne[bool](ctx, `SELECT EXISTS(SELECT 1 FROM memberships m JOIN users u ON u.id=m.user_id
        WHERE m.organization_id=? AND lower(u.email)=?)`, board.OrganizationID, input.Email)
	if err != nil {
		return err
	}
	if member {
		return web.Errorf(409, "This person already belongs to the organization.")
	}
	now := date.Now(ctx)
	_, err = db.Exec(ctx, "DELETE FROM board_guests WHERE board_id=? AND email=? AND user_id IS NULL AND expires_at<=?", board.ID, input.Email, now.UnixMilli())
	if err != nil {
		return err
	}
	input.ID = str.ULID()
	_, err = db.Exec(ctx, `INSERT INTO board_guests (id,board_id,email,role,inviter_id,expires_at)
        VALUES (?,?,?,?,?,?)`, input.ID, board.ID, input.Email, input.Role, board.MemberID, now.Add(48*time.Hour).UnixMilli())
	if db.IsUniqueViolation(err) {
		return web.Errorf(409, "This person is already a guest or has a pending invitation.")
	}
	return err
}
