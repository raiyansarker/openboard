package policies

import (
	"context"

	"app/models"
	"go.laravel.com/auth"
)

func manageMember(actor, target models.Membership) auth.Ability[models.User] {
	return func(ctx context.Context, user *models.User) error {
		if err := holds(actor, MemberUpdate)(ctx, user); err != nil {
			return err
		}
		if target.OrganizationID != actor.OrganizationID || target.ID == "" || !target.Role.Valid() {
			return auth.DenyAsNotFound()
		}
		if actor.ID == target.ID || actor.UserID == target.UserID {
			return auth.Deny("Use Leave to remove your own membership.")
		}
		if target.Role == models.Owner && !Can(actor.Role, MemberGrantOwnership) {
			return auth.Deny("Only owners can manage another owner.")
		}
		return nil
	}
}

func UpdateMember(actor, target models.Membership, role models.Role) auth.Ability[models.User] {
	return func(ctx context.Context, user *models.User) error {
		if err := manageMember(actor, target)(ctx, user); err != nil {
			return err
		}
		return auth.Allow(role.Valid() && (role != models.Owner || Can(actor.Role, MemberGrantOwnership)))
	}
}

func RemoveMember(actor, target models.Membership) auth.Ability[models.User] {
	return manageMember(actor, target)
}

func ViewOpenAssignments(actor, target models.Membership) auth.Ability[models.User] {
	return func(ctx context.Context, user *models.User) error {
		if err := ViewOrganization(actor)(ctx, user); err != nil {
			return err
		}
		if target.ID == "" || !target.Role.Valid() || target.OrganizationID != actor.OrganizationID {
			return auth.DenyAsNotFound()
		}
		return nil
	}
}
