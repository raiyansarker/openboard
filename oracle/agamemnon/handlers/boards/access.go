package boards

import (
	"context"

	"app/models"
	"app/policies"

	"go.laravel.com/auth"
	"go.laravel.com/db"
	"go.laravel.com/web"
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
		"manageSharing": policies.ManageSharing(actor, actor.OrganizationID),
		"deleteList":    policies.ChangeBoard(actor, actor.OrganizationID, "list.delete"),
		"deleteBoard":   policies.ChangeBoard(actor, actor.OrganizationID, "board.delete"),
	})
	return Access{ID: actor.ID, Role: actor.Role, Can: can}, err
}

type Participant struct {
	ID   string `json:"id"`
	Name string `json:"name"`
}

// Board pickers only need display names and membership IDs. Contact
// details and administrative permissions stay in the People view.
func Roster(r *web.Request) *web.Response {
	var people []Participant
	err := db.Transaction(r, func(ctx context.Context) error {
		board, err := scoped(ctx, r)
		if err != nil {
			return err
		}
		rows, err := db.Select[struct{ ID, Name, Email string }](ctx, `SELECT m.id,u.name,u.email
            FROM memberships m JOIN users u ON u.id=m.user_id WHERE m.organization_id=?
            ORDER BY m.id=? DESC,u.name COLLATE NOCASE,m.id`, board.OrganizationID, board.MemberID)
		if err != nil {
			return err
		}
		people = make([]Participant, len(rows))
		for i, person := range rows {
			people[i] = Participant{ID: person.ID, Name: displayName(&models.User{Name: person.Name, Email: person.Email})}
		}
		return nil
	})
	return result(people, err)
}
