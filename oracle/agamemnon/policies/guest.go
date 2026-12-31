package policies

import (
	"context"
	"strings"

	"app/models"
	"go.laravel.com/auth"
	"go.laravel.com/date"
)

func InviteGuest(actor models.Membership, organizationID string, role models.GuestRole) auth.Ability[models.User] {
	return func(ctx context.Context, user *models.User) error {
		if err := ManageSharing(actor, organizationID)(ctx, user); err != nil {
			return err
		}
		return auth.Allow(role.Valid() && user.EmailVerifiedAt != nil)
	}
}

func ReviewGuestOffer(grant models.BoardGuest) auth.Ability[models.User] {
	return func(ctx context.Context, user *models.User) error {
		if user.EmailVerifiedAt == nil || user.ID == "" || user.Email == "" || !strings.EqualFold(grant.Email, user.Email) ||
			grant.ID == "" || grant.BoardID == "" || !grant.Role.Valid() {
			return auth.DenyAsNotFound()
		}
		if grant.UserID != nil {
			if *grant.UserID != user.ID {
				return auth.DenyAsNotFound()
			}
		} else if grant.ExpiresAt <= date.Now(ctx).UnixMilli() {
			return auth.DenyAsNotFound()
		}
		return nil
	}
}

func ViewGuestBoard(grant models.BoardGuest, boardID string) auth.Ability[models.User] {
	return func(ctx context.Context, user *models.User) error {
		if err := ReviewGuestOffer(grant)(ctx, user); err != nil {
			return err
		}
		if grant.BoardID != boardID || grant.UserID == nil {
			return auth.DenyAsNotFound()
		}
		return nil
	}
}

// Guest editors never acquire an organization role. Examine keys before
// decoding the patch so that even an explicit null requires permission.
func EditGuestBoard(grant models.BoardGuest, boardID, action string, fields []string) auth.Ability[models.User] {
	return func(ctx context.Context, user *models.User) error {
		if err := ViewGuestBoard(grant, boardID)(ctx, user); err != nil {
			return err
		}
		if grant.Role != models.Editor {
			return auth.Deny("This board is view-only.")
		}
		switch action {
		case "list.create", "list.update", "card.move":
			return nil
		case "card.create":
			for _, field := range fields {
				if field != "labels" && field != "dueDate" && field != "cover" {
					return auth.Deny("Guest editors cannot set this field.")
				}
			}
			return nil
		case "card.update":
			for _, field := range fields {
				switch field {
				case "title", "completed", "dueDate", "checklist":
				default:
					return auth.Deny("Guest editors cannot change this field.")
				}
			}
			return auth.Allow(len(fields) > 0)
		default:
			return auth.Deny("This action requires organization membership.")
		}
	}
}
