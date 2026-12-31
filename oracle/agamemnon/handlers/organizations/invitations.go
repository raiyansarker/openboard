package organizations

import (
	"context"
	"encoding/json"
	"time"

	"app/invites"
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

// offered is the role a form asks for. It is read leniently on purpose: the
// invite policy, not the decoder, decides which roles may be handed out, so a
// list, a number or a word nobody grants is a refusal rather than a malformed
// body. That keeps one answer for every role a manager may not give.
type offered string

func (o *offered) UnmarshalJSON(data []byte) error {
	var name string
	if json.Unmarshal(data, &name) != nil {
		*o = ""
		return nil
	}
	*o = offered(name)
	return nil
}

type invitationForm struct {
	Email  string  `json:"email" transform:"lowercase"`
	Role   offered `json:"role"`
	Resend bool    `json:"resend"`
}

func (f *invitationForm) Rules() validation.Rules {
	return validation.For(f,
		rule.Field(&f.Email, rule.Required, rule.Max(254), rule.Email),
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
	var offer *invites.Invitation
	response := changeTeamResult(r, func(ctx context.Context, org string, actor models.Membership) (invitation, error) {
		if err := auth.Authorize(ctx, policies.InviteMember(actor, models.Role(input.Role))); err != nil {
			return invitation{}, err
		}
		exists, err := db.SelectOne[bool](ctx, `SELECT EXISTS(
			SELECT 1 FROM memberships m JOIN users u ON u.id=m.user_id
			WHERE m.organization_id=? AND lower(u.email)=?)`, org, input.Email)
		if err != nil {
			return invitation{}, err
		}
		if exists {
			return invitation{}, &web.Error{Status: 409, Message: "This person is already a member."}
		}
		now := date.Now(ctx)
		if _, err = db.Exec(ctx, "DELETE FROM invitations WHERE organization_id=? AND expires_at<=?", org, now); err != nil {
			return invitation{}, err
		}
		expires := now.Add(invitationLifetime)
		// A resend keeps the link the first offer handed out, so a manager can
		// chase a person without invalidating the address they already have.
		sent := invitation{Email: input.Email, Role: models.Role(input.Role), ExpiresAt: expires}
		if input.Resend {
			row, err := db.SelectOne[invitationRow](ctx, `UPDATE invitations SET role=?,expires_at=?
				WHERE organization_id=? AND email=? RETURNING id,email,role,expires_at`,
				models.Role(input.Role), expires, org, input.Email)
			if err != nil {
				return invitation{}, &web.Error{Status: 404, Message: "There is no invitation to resend."}
			}
			sent.ID, sent.Email, sent.Role, sent.ExpiresAt = row.ID, row.Email, row.Role, row.ExpiresAt
		} else {
			sent.ID = str.ULID()
			_, err = db.Exec(ctx, `INSERT INTO invitations(id,organization_id,inviter_id,email,role,expires_at)
				VALUES (?,?,?,?,?,?)`, sent.ID, org, actor.ID, input.Email, models.Role(input.Role), expires)
			if db.IsUniqueViolation(err) {
				return invitation{}, &web.Error{Status: 409, Message: "An invitation is already pending for this email."}
			}
			if err != nil {
				return invitation{}, err
			}
		}
		names, err := db.SelectOne[names](ctx, `SELECT u.name AS inviter_name,u.email AS inviter_email,o.name AS organization_name
			FROM organizations o
			JOIN memberships m ON m.organization_id=o.id AND m.id=?
			JOIN users u ON u.id=m.user_id
			WHERE o.id=?`, actor.ID, org)
		if err != nil {
			return invitation{}, err
		}
		sent.OrganizationName, sent.InviterName = names.OrganizationName, names.InviterName
		sent.InviterEmail = names.InviterEmail
		offer = &invites.Invitation{
			Kind:             invites.Organization,
			ID:               sent.ID,
			Email:            sent.Email,
			SenderID:         actor.UserID,
			InviterName:      names.InviterName,
			OrganizationName: names.OrganizationName,
			Role:             string(sent.Role),
			ExpiresAt:        sent.ExpiresAt,
		}
		return sent, nil
	})
	// The invitation is committed, so a mailing problem can no longer undo it.
	// A manager can always copy the link instead.
	if offer != nil && response.Status == 200 {
		invites.Queue(r, *offer)
	}
	return response
}

// invitationRow is what inviting answers with: the link a manager can copy and
// the role it grants, whether the offer is new or resent.
type invitationRow struct {
	ID        string      `json:"id"`
	Email     string      `json:"email"`
	Role      models.Role `json:"role"`
	ExpiresAt time.Time   `json:"expiresAt"`
}

// names are the display values an invitation email shows.
type names struct {
	InviterName      string `json:"inviterName"`
	InviterEmail     string `json:"inviterEmail"`
	OrganizationName string `json:"organizationName"`
}

// invitationLifetime is how long an invitation stays acceptable.
const invitationLifetime = 48 * time.Hour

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
	// An invitation names an address, so only a verified one can answer it. The
	// page tells the person to sign in with the address the offer was sent to.
	verified, err := db.SelectOne[bool](r, `SELECT EXISTS(
		SELECT 1 FROM users WHERE id=? AND email_verified_at IS NOT NULL)`, user)
	if err != nil {
		return web.Fail(err)
	}
	if !verified {
		return web.Fail(&web.Error{Status: 403, Message: "Use the verified email address on the invitation."})
	}
	err = db.Transaction(r, func(ctx context.Context) error {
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
	rows, err := db.Select[delivery](r, `SELECT i.id AS id,
		(SELECT CASE WHEN status='queued' AND queued_at<? THEN 'unknown' ELSE status END
		 FROM invitation_mail WHERE invitation_id=i.id AND queued_at>?
		 ORDER BY queued_at DESC LIMIT 1) AS status
		FROM invitations i
		WHERE i.organization_id=? AND i.expires_at>?
		ORDER BY i.expires_at,i.id`, date.Now(r).Add(-invites.Window).UnixMilli(), date.Now(r).Add(-invites.Retention).UnixMilli(), actor.OrganizationID, date.Now(r))
	if err != nil {
		return web.Fail(err)
	}

	return web.JSON(map[string]any{"enabled": services.From(r).Mail.OrganizationConfigured(), "deliveries": rows})
}

// delivery is one invitation's email state for the people screen.
type delivery struct {
	ID     string  `json:"id"`
	Status *string `json:"status"`
}
