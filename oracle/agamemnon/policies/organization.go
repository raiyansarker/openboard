// Package policies defines the abilities shared by HTTP handlers, live
// subscriptions and the permission hints returned to the client.
package policies

import (
	"context"
	"net/http"

	"app/models"
	"go.laravel.com/auth"
)

// Membership is organization-specific. Even an owner has no privileges
// outside that organization or under a different signed-in account.
func ViewOrganization(actor models.Membership) auth.Ability[models.User] {
	return func(_ context.Context, user *models.User) error {
		if actor.ID == "" || actor.OrganizationID == "" || actor.UserID == "" || actor.UserID != user.ID || !actor.Role.Valid() {
			return auth.DenyAsNotFound()
		}
		return nil
	}
}

// holds verifies the tenant boundary and then the role's permission, so a
// caller never reads one without the other.
func holds(actor models.Membership, permission Permission) auth.Ability[models.User] {
	return func(ctx context.Context, user *models.User) error {
		if err := ViewOrganization(actor)(ctx, user); err != nil {
			return err
		}
		return authorize(actor.Role, permission)
	}
}

func manager(actor models.Membership) auth.Ability[models.User] {
	return holds(actor, OrganizationUpdate)
}

func UpdateOrganization(actor models.Membership) auth.Ability[models.User] {
	return manager(actor)
}

func LeaveOrganization(actor models.Membership, owners int) auth.Ability[models.User] {
	return func(ctx context.Context, user *models.User) error {
		if err := ViewOrganization(actor)(ctx, user); err != nil {
			return err
		}
		if actor.Role == models.Owner && owners <= 1 {
			return &auth.Denial{Status: http.StatusConflict, Message: "Make another member an owner before leaving."}
		}
		return nil
	}
}
