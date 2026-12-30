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

// New commands have no grant until explicitly added here. An owner is
// subject to the same tenant boundary and the same command allowlist.
func ChangeBoard(actor models.Membership, organizationID, action string) auth.Ability[models.User] {
	return func(ctx context.Context, user *models.User) error {
		if err := ViewBoard(actor, organizationID)(ctx, user); err != nil {
			return err
		}
		switch action {
		case "board.rename", "board.design", "board.assign", "board.cover", "board.cover.remove",
			"list.create", "list.update", "list.move",
			"card.create", "card.update", "card.move", "card.delete", "comment.create", "comment.react":
			return nil
		case "board.publish":
			return ManageSharing(actor, organizationID)(ctx, user)
		case "board.delete", "list.delete":
			return manager(actor)(ctx, user)
		default:
			return auth.Deny("This board action has no permission grant.")
		}
	}
}

func SendChat(actor models.Membership, organizationID string) auth.Ability[models.User] {
	return ViewBoard(actor, organizationID)
}
