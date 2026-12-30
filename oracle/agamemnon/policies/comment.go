package policies

import (
	"context"

	"app/models"
	"go.laravel.com/auth"
)

func DeleteComment(actor models.Membership, organizationID, authorID string) auth.Ability[models.User] {
	return func(ctx context.Context, user *models.User) error {
		if err := ViewBoard(actor, organizationID)(ctx, user); err != nil {
			return err
		}
		if actor.ID != authorID {
			return auth.Deny("You can only delete your own comments.")
		}
		return nil
	}
}
