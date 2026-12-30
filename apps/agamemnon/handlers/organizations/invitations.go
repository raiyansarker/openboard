package organizations

import (
	"context"
	"net/http"
	"time"

	"app/models"
	"app/services"
	"app/workspace"

	"go.laravel.com/db"
	"go.laravel.com/validation"
	"go.laravel.com/validation/rule"
	"go.laravel.com/web"
)

type invitation struct {
	ID               string      `json:"id"`
	Email            string      `json:"email"`
	Role             models.Role `json:"role"`
	ExpiresAt        time.Time   `json:"expiresAt"`
	OrganizationName string      `json:"organizationName"`
	InviterName      string      `json:"inviterName"`
}

type invitationForm struct {
	Email string      `json:"email" transform:"lowercase"`
	Role  models.Role `json:"role"`
}

func (f *invitationForm) Rules() validation.Rules {
	return validation.For(f,
		rule.Field(&f.Email, rule.Required, rule.Max(254), rule.Email),
		rule.Field(&f.Role, rule.Required, rule.In(models.Member, models.Admin)),
	)
}

const offers = `SELECT i.id,i.email,i.role,i.expires_at,o.name AS organization_name,u.name AS inviter_name
	FROM invitations i
	JOIN organizations o ON o.id=i.organization_id
	JOIN memberships issuer ON issuer.id=i.inviter_id AND issuer.role IN ('admin','owner')
	JOIN users u ON u.id=issuer.user_id
	WHERE i.expires_at>now()`

func Invitations(r *web.Request) *web.Response {
	org := r.PathValue("organization")
	user := models.CurrentUser(r).ID
	actor, err := actorFor(r, org, user)
	if err != nil {
		return web.Fail(err)
	}
	if !actor.Role.Manager() {
		return web.Abort(http.StatusForbidden)
	}
	rows, err := db.Select[invitation](r, offers+` AND i.organization_id=? AND EXISTS (
		SELECT 1 FROM memberships WHERE organization_id=i.organization_id AND user_id=?
		AND role IN ('owner','admin')) ORDER BY i.expires_at,i.id`, org, user)
	if err != nil {
		return web.Fail(err)
	}
	return web.JSON(rows)
}

func Invite(r *web.Request) *web.Response {
	input, err := r.Validate[invitationForm]()
	if err != nil {
		return web.Fail(err)
	}
	return changeTeam(r, func(ctx context.Context, org string, actor models.Membership) error {
		if !actor.Role.Manager() || models.CurrentUser(r).EmailVerifiedAt == nil {
			return &web.Error{Status: http.StatusForbidden, Message: "Only verified managers can invite people."}
		}
		exists, err := db.SelectOne[bool](ctx, `SELECT EXISTS(
			SELECT 1 FROM memberships m JOIN users u ON u.id=m.user_id
			WHERE m.organization_id=? AND lower(u.email)=?)`, org, input.Email)
		if err != nil {
			return err
		}
		if exists {
			return &web.Error{Status: 409, Message: "This person is already a member."}
		}
		if _, err = db.Exec(ctx, "DELETE FROM invitations WHERE organization_id=? AND expires_at<=now()", org); err != nil {
			return err
		}
		_, err = db.Exec(ctx, `INSERT INTO invitations(organization_id,inviter_id,email,role)
			VALUES (?,?,?,?)`, org, actor.ID, input.Email, input.Role)
		if db.IsUniqueViolation(err) {
			return &web.Error{Status: 409, Message: "An invitation is already pending for this email."}
		}
		return err
	})
}

func Revoke(r *web.Request) *web.Response {
	return changeTeam(r, func(ctx context.Context, org string, actor models.Membership) error {
		if !actor.Role.Manager() {
			return &web.Error{Status: http.StatusForbidden}
		}
		_, err := db.SelectOne[string](ctx, "DELETE FROM invitations WHERE organization_id=? AND id=? RETURNING id", org, r.PathValue("invitation"))
		return err
	})
}

func Inbox(r *web.Request) *web.Response {
	rows, err := db.Select[invitation](r, offers+` AND i.email=(
		SELECT lower(email) FROM users WHERE id=? AND email_verified_at IS NOT NULL)
		ORDER BY i.expires_at,i.id`, models.CurrentUser(r).ID)
	if err != nil {
		return web.Fail(err)
	}
	return web.JSON(rows)
}

func Accept(r *web.Request) *web.Response  { return respond(r, true) }
func Decline(r *web.Request) *web.Response { return respond(r, false) }

func respond(r *web.Request, accept bool) *web.Response {
	user := models.CurrentUser(r).ID
	id := r.PathValue("invitation")
	err := db.Transaction(r, func(ctx context.Context) error {
		// Acquire the same organization lock as revocations and role changes.
		// A forwarded link must not identify the team to a different account.
		org, err := db.SelectOne[string](ctx, `SELECT o.id FROM organizations o
			JOIN invitations i ON i.organization_id=o.id
			JOIN users u ON lower(u.email)=i.email
			WHERE i.id=? AND u.id=? AND u.email_verified_at IS NOT NULL
			FOR UPDATE OF o`, id, user)
		if err != nil {
			return err
		}

		// Consume once, rechecking both parties after the lock. A failed join rolls back the deletion.
		role, err := db.SelectOne[models.Role](ctx, `DELETE FROM invitations i USING memberships issuer, users recipient
			WHERE i.id=? AND i.organization_id=? AND i.expires_at>clock_timestamp()
			AND issuer.id=i.inviter_id AND issuer.role IN ('admin','owner')
			AND recipient.id=? AND lower(recipient.email)=i.email AND recipient.email_verified_at IS NOT NULL
			RETURNING i.role`, id, org, user)
		if err != nil || !accept {
			return err
		}
		// A stale offer must never promote or demote an existing member.
		if _, err = db.Exec(ctx, `INSERT INTO memberships(organization_id,user_id,role)
			VALUES (?,?,?) ON CONFLICT (user_id,organization_id) DO NOTHING`, org, user, role); err != nil {
			return err
		}
		return workspace.Activate(ctx, r, org)
	})
	if err != nil {
		return web.Fail(err)
	}
	if accept {
		services.From(r).Live.Reauthorize()
	}
	return web.NoContent()
}
