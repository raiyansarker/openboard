package boards

import (
	"app/models"
	"app/policies"
	"context"
	"go.laravel.com/auth"
)

type Access struct {
	ID   string               `json:"id"`
	Role models.Role          `json:"role"`
	Can  policies.Permissions `json:"can"`
}

func (b Board) actor() models.Membership {
	return models.Membership{ID: b.MemberID, Role: b.Role, UserID: b.ViewerID, OrganizationID: b.OrganizationID}
}

func accessFor(ctx context.Context, user *models.User, actor models.Membership) (Access, error) {
	can, err := policies.Evaluate(ctx, user, map[string]auth.Ability[models.User]{
		"deleteList":  policies.ChangeBoard(actor, actor.OrganizationID, "list.delete"),
		"deleteBoard": policies.ChangeBoard(actor, actor.OrganizationID, "board.delete"),
	})
	return Access{ID: actor.ID, Role: actor.Role, Can: can}, err
}
