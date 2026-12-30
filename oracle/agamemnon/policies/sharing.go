package policies

import (
	"context"

	"app/models"
	"go.laravel.com/auth"
)

func ManageSharing(actor models.Membership, organizationID string) auth.Ability[models.User] {
	return func(ctx context.Context, user *models.User) error {
		if err := ViewBoard(actor, organizationID)(ctx, user); err != nil {
			return err
		}
		return authorize(actor.Role, BoardPublish)
	}
}

// A session grants no special rights on a public URL. The caller must
// present a live publication key, even if they own the board.
func ViewPublication(key string, current *string) auth.GuestAbility[models.User] {
	return func(_ context.Context, _ *models.User) error {
		if current == nil || key == "" || key != *current {
			return auth.DenyAsNotFound()
		}
		return nil
	}
}
