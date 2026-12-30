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
		return auth.Allow(role == models.Member || role == models.Admin)
	}
}

func RevokeInvitation(actor models.Membership) auth.Ability[models.User] {
	return holds(actor, InvitationCancel)
}
