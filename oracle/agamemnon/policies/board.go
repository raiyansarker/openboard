package policies

import (
	"context"

	"app/models"
	"go.laravel.com/auth"
)

func CreateBoard(actor models.Membership) auth.Ability[models.User] {
	return ViewOrganization(actor)
}

func ViewBoard(actor models.Membership, organizationID string) auth.Ability[models.User] {
	return func(ctx context.Context, user *models.User) error {
		if actor.OrganizationID != organizationID {
			return auth.DenyAsNotFound()
		}
		return ViewOrganization(actor)(ctx, user)
	}
}

// A board write needs the tenant boundary and a grant from the permission
// table. Commands nobody granted are denied, so adding a command to the parser
// cannot silently open it to every member.
func ChangeBoard(actor models.Membership, organizationID, action string) auth.Ability[models.User] {
	return func(ctx context.Context, user *models.User) error {
		if err := ViewBoard(actor, organizationID)(ctx, user); err != nil {
			return err
		}
		if !Can(actor.Role, Permission(action)) {
			return auth.Deny("This board action has no permission grant.")
		}
		return nil
	}
}

func SendChat(actor models.Membership, organizationID string) auth.Ability[models.User] {
	return ViewBoard(actor, organizationID)
}
