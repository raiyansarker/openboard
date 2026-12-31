package policies

import (
	"context"

	"app/models"
	"go.laravel.com/auth"
)

func ViewInvitations(actor models.Membership) auth.Ability[models.User] {
	return holds(actor, InvitationView)
}

func InviteMember(actor models.Membership, role models.Role) auth.Ability[models.User] {
	return func(ctx context.Context, user *models.User) error {
		if err := holds(actor, InvitationCreate)(ctx, user); err != nil {
			return err
		}
		if user.EmailVerifiedAt == nil {
			return auth.Deny("Verify your email before inviting people.")
		}
		// Owners are promoted from the roster, never invited: an invitation
		// that granted ownership would be a way around that rule.
		if role != models.Member && role != models.Admin {
			return auth.Deny("Invite a member or admin. Promote owners from Members.")
		}
		return nil
	}
}

func RevokeInvitation(actor models.Membership) auth.Ability[models.User] {
	return holds(actor, InvitationCancel)
}
