package boards

import (
	"context"
	"strings"
	"time"

	"app/invites"
	"app/models"
	"app/policies"
	"app/services"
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

// guest is one row of the guest list. Delivery reports what happened to the
// invitation email, so a manager can tell a pending invitation from a broken
// address without leaving the screen.
type guest struct {
	ID        string           `json:"id"`
	Email     string           `json:"email"`
	Role      models.GuestRole `json:"role"`
	Accepted  bool             `json:"accepted"`
	ExpiresAt int64            `json:"expiresAt"`
	Delivery  *string          `json:"delivery"`
}

func Guests(r *web.Request) *web.Response {
	var guests []guest
	err := db.Transaction(r, func(ctx context.Context) error {
		board, err := managedBoard(ctx, r)
		if err != nil {
			return err
		}
		now := date.Now(ctx)
		guests, err = db.Select[guest](ctx, `SELECT g.id,g.email,g.role,g.expires_at,g.user_id IS NOT NULL AS accepted,
            (SELECT CASE WHEN m.status='queued' AND m.queued_at<? THEN 'unknown' ELSE m.status END
             FROM invitation_mail m WHERE m.invitation_id=g.id AND m.queued_at>?
             ORDER BY m.queued_at DESC LIMIT 1) AS delivery
            FROM board_guests g WHERE g.board_id=? AND (g.user_id IS NOT NULL OR g.expires_at>?)
            ORDER BY g.email`, now.Add(-invites.Window).UnixMilli(), now.Add(-invites.Retention).UnixMilli(), board.ID, now.UnixMilli())

		return err
	})

	return result(map[string]any{"guests": guests, "mailEnabled": services.From(r).Mail.BoardConfigured()}, err)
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
	var offer *invites.Invitation
	err := db.Transaction(r, func(ctx context.Context) error {
		board, err := managedBoard(ctx, r)
		if err != nil {
			return err
		}
		now := date.Now(ctx)
		switch input.Action {
		case "invite":
			if err := auth.Authorize(ctx, policies.InviteGuest(board.actor(), board.OrganizationID, input.Role)); err != nil {
				return err
			}
			offer, err = input.invite(ctx, board)

			return err
		case "revoke":
			_, err = db.SelectOne[string](ctx, `DELETE FROM board_guests WHERE id=? AND board_id=? RETURNING id`, input.ID, board.ID)
		case "role":
			_, err = db.SelectOne[string](ctx, `UPDATE board_guests SET role=? WHERE id=? AND board_id=?
                AND (user_id IS NOT NULL OR expires_at>?) RETURNING id`, input.Role, input.ID, board.ID, now.UnixMilli())
		case "resend":
			// Resending is a delivery action, so it needs delivery. A
			// manager can still copy the link.
			if !services.From(r).Mail.BoardConfigured() {
				return web.Errorf(503, "Email is unavailable. Copy the invitation link instead.")
			}
			offer, err = resend(ctx, board, input.ID, now)

			return err
		}

		return err
	})
	if err != nil {
		return result(nil, err)
	}
	state := invites.Failed
	if offer != nil {
		// The invitation exists, so mail runs after the commit: a provider
		// problem must not take a usable invitation with it.
		state = invites.Queue(r, *offer)
	}
	if input.Action == "invite" {
		return web.JSON(map[string]any{"id": input.ID, "mail": state}).WithStatus(201)
	}
	if input.Action == "resend" {
		return web.JSON(map[string]any{"id": input.ID, "mail": state})
	}

	return web.JSON(map[string]bool{"ok": true})
}

// resend extends a pending guest's invitation and returns what the new email
// needs. A guest who already accepted has nothing to resend.
func resend(ctx context.Context, board Board, id string, now time.Time) (*invites.Invitation, error) {
	type pending struct {
		Email string           `json:"email"`
		Role  models.GuestRole `json:"role"`
		ID    string           `json:"id"`
	}
	row, err := db.SelectOne[pending](ctx, `UPDATE board_guests SET expires_at=? WHERE id=? AND board_id=?
        AND user_id IS NULL AND expires_at>? RETURNING id,email,role`,
		now.Add(guestLifetime).UnixMilli(), id, board.ID, now.UnixMilli())
	if err != nil {
		return nil, err
	}

	return invitation(ctx, board, row.ID, row.Email, row.Role, now)
}

// invitation gathers the names an invitation email shows.
func invitation(ctx context.Context, board Board, id, email string, role models.GuestRole, now time.Time) (*invites.Invitation, error) {
	names, err := db.SelectOne[guestNames](ctx, `SELECT o.name AS organization_name,u.name AS inviter_name
        FROM boards b JOIN organizations o ON o.id=b.organization_id JOIN users u ON u.id=?
        WHERE b.id=?`, board.ViewerID, board.ID)
	if err != nil {
		return nil, err
	}

	return &invites.Invitation{
		Kind:             invites.Board,
		ID:               id,
		Email:            email,
		SenderID:         board.ViewerID,
		InviterName:      names.InviterName,
		OrganizationName: names.OrganizationName,
		BoardName:        board.Title,
		Role:             string(role),
		ExpiresAt:        now.Add(guestLifetime),
	}, nil
}

// guestNames are the display values a board invitation email shows.
type guestNames struct {
	InviterName      string `json:"inviterName"`
	OrganizationName string `json:"organizationName"`
}

// guestLifetime is how long a board invitation stays acceptable.
const guestLifetime = 48 * time.Hour

func (input *guestChange) invite(ctx context.Context, board Board) (*invites.Invitation, error) {
	failed, err := validation.Validate(ctx, input, rule.Field(&input.Email, rule.Required, rule.Max(254), rule.Email))
	if err != nil {
		return nil, err
	}
	if len(failed) > 0 {
		return nil, web.Errorf(400, "Enter a valid email address.")
	}
	member, err := db.SelectOne[bool](ctx, `SELECT EXISTS(SELECT 1 FROM memberships m JOIN users u ON u.id=m.user_id
        WHERE m.organization_id=? AND lower(u.email)=?)`, board.OrganizationID, input.Email)
	if err != nil {
		return nil, err
	}
	if member {
		return nil, web.Errorf(409, "This person already belongs to the organization.")
	}
	now := date.Now(ctx)
	_, err = db.Exec(ctx, "DELETE FROM board_guests WHERE board_id=? AND email=? AND user_id IS NULL AND expires_at<=?", board.ID, input.Email, now.UnixMilli())
	if err != nil {
		return nil, err
	}
	input.ID = str.ULID()
	_, err = db.Exec(ctx, `INSERT INTO board_guests (id,board_id,email,role,inviter_id,expires_at)
        VALUES (?,?,?,?,?,?)`, input.ID, board.ID, input.Email, input.Role, board.MemberID, now.Add(guestLifetime).UnixMilli())
	if db.IsUniqueViolation(err) {
		return nil, web.Errorf(409, "This person is already a guest or has a pending invitation.")
	}
	if err != nil {
		return nil, err
	}

	return invitation(ctx, board, input.ID, input.Email, input.Role, now)
}
