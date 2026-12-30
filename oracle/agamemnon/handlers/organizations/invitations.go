package organizations

import (
	"context"
	"time"

	"app/models"
	"app/policies"
	"app/services"
	"app/workspace"

	"go.laravel.com/auth"
	"go.laravel.com/date"
	"go.laravel.com/db"
	"go.laravel.com/str"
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
	// Better Auth exposed the inviter's address; the invitation screen names it.
	InviterEmail string `json:"inviterEmail"`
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

const offers = `SELECT i.id,i.email,i.role,i.expires_at,o.name AS organization_name,u.name AS inviter_name,u.email AS inviter_email
	FROM invitations i
	JOIN organizations o ON o.id=i.organization_id
	JOIN memberships issuer ON issuer.id=i.inviter_id AND issuer.role IN ('admin','owner')
	JOIN users u ON u.id=issuer.user_id
	WHERE i.expires_at>?`

func Invitations(r *web.Request) *web.Response {
	org := r.PathValue("organization")
	user := models.CurrentUser(r).ID
	actor, err := actorFor(r, org, user)
	if err != nil {
		return web.Fail(err)
	}
	if err := auth.Authorize(r, policies.ViewInvitations(actor)); err != nil {
		return web.Fail(err)
	}
	rows, err := db.Select[invitation](r, offers+` AND i.organization_id=? AND EXISTS (
		SELECT 1 FROM memberships WHERE organization_id=i.organization_id AND user_id=?
		AND role IN ('owner','admin')) ORDER BY i.expires_at,i.id`, date.Now(r), org, user)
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
		if err := auth.Authorize(ctx, policies.InviteMember(actor, input.Role)); err != nil {
			return err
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
		now := date.Now(ctx)
		if _, err = db.Exec(ctx, "DELETE FROM invitations WHERE organization_id=? AND expires_at<=?", org, now); err != nil {
			return err
		}
		_, err = db.Exec(ctx, `INSERT INTO invitations(id,organization_id,inviter_id,email,role,expires_at)
			VALUES (?,?,?,?,?,?)`, str.ULID(), org, actor.ID, input.Email, input.Role, now.Add(48*time.Hour))
		if db.IsUniqueViolation(err) {
			return &web.Error{Status: 409, Message: "An invitation is already pending for this email."}
		}
		return err
	})
}

func Revoke(r *web.Request) *web.Response {
	return changeTeam(r, func(ctx context.Context, org string, actor models.Membership) error {
		if err := auth.Authorize(ctx, policies.RevokeInvitation(actor)); err != nil {
			return err
		}
		_, err := db.SelectOne[string](ctx, "DELETE FROM invitations WHERE organization_id=? AND id=? RETURNING id", org, r.PathValue("invitation"))
		return err
	})
}

func Inbox(r *web.Request) *web.Response {
	rows, err := db.Select[invitation](r, offers+` AND i.email=(
		SELECT lower(email) FROM users WHERE id=? AND email_verified_at IS NOT NULL)
		ORDER BY i.expires_at,i.id`, date.Now(r), models.CurrentUser(r).ID)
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
		// Claim the invitation once, only for the verified recipient
		// while the inviter is still a manager. A failed join rolls back.
		type grant struct {
			OrganizationID string
			Role           models.Role
		}
		offer, err := db.SelectOne[grant](ctx, `DELETE FROM invitations
            WHERE id=? AND expires_at>?
            AND email=(SELECT lower(email) FROM users WHERE id=? AND email_verified_at IS NOT NULL)
            AND EXISTS (
                SELECT 1 FROM memberships WHERE id=invitations.inviter_id
                AND organization_id=invitations.organization_id AND role IN ('admin','owner')
            )
            RETURNING organization_id,role`, id, date.Now(ctx), user)
		if err != nil || !accept {
			return err
		}
		// A stale offer must never promote or demote an existing member.
		if _, err = db.Exec(ctx, `INSERT INTO memberships(id,organization_id,user_id,role)
            VALUES (?,?,?,?) ON CONFLICT(user_id,organization_id) DO NOTHING`, str.ULID(), offer.OrganizationID, user, offer.Role); err != nil {
			return err
		}
		return workspace.Activate(ctx, r, offer.OrganizationID)
	})
	if err != nil {
		return web.Fail(err)
	}
	if accept {
		services.From(r).Live.Reauthorize()
	}
	return web.NoContent()
}

// Managers can always copy a link, including when outbound mail is off.
func InvitationMail(r *web.Request) *web.Response {
	actor, err := actorFor(r, r.PathValue("organization"), models.CurrentUser(r).ID)
	if err != nil {
		return web.Fail(err)
	}
	if err := auth.Authorize(r, policies.ViewInvitations(actor)); err != nil {
		return web.Fail(err)
	}
	return web.JSON(map[string]any{"enabled": false, "deliveries": []any{}})
}
