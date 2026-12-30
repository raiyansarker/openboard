package policies

import (
	"context"

	"app/models"
	"go.laravel.com/auth"
)

type Permissions map[string]bool

// Evaluate computes display hints only. A mutation always authorizes
// independently against the records read inside its transaction.
func Evaluate(ctx context.Context, user *models.User, abilities map[string]auth.Ability[models.User]) (Permissions, error) {
	can := make(Permissions, len(abilities))
	for name, ability := range abilities {
		allowed, err := auth.Allows(ctx, user, ability)
		if err != nil {
			return nil, err
		}
		can[name] = allowed
	}
	return can, nil
}
