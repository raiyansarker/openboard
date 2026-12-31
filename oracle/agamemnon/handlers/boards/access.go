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

// The mention and assignment pickers also search by email. This directory
// is available only to selected team members, never to shared board links.
func Contacts(r *web.Request) *web.Response {
	type contact struct {
		ID    string      `json:"id"`
		Name  string      `json:"name"`
		Email string      `json:"email"`
		Image *string     `json:"image"`
		Role  models.Role `json:"role"`
	}
	var people []contact
	err := db.Transaction(r, func(ctx context.Context) error {
		board, err := scoped(ctx, r)
		if err != nil {
			return err
		}
		people, err = db.Select[contact](ctx, `SELECT m.id,u.name,u.email,u.image,m.role FROM memberships m
    JOIN users u ON u.id=m.user_id WHERE m.organization_id=? ORDER BY m.id=? DESC,u.name COLLATE NOCASE,m.id`,
			board.OrganizationID, board.MemberID)
		for i, p := range people {
			people[i].Name = displayName(&models.User{Name: p.Name, Email: p.Email})
		}
		return err
	})
	return result(people, err)
}

type pickerBoard struct {
	ID           string  `json:"id"`
	Title        string  `json:"title"`
	Cover        *string `json:"cover"`
	CoverVersion *int64  `json:"coverVersion"`
}

// Browsing another team's boards and thumbnails never switches the session.
func Picker(r *web.Request) *web.Response {
	var items []pickerBoard
	err := db.Transaction(r, func(ctx context.Context) error {
		viewer, err := pickerMembership(ctx, r)
		if err != nil {
			return err
		}
		items, err = db.Select[pickerBoard](ctx, "SELECT id,title,cover,cover_version FROM boards WHERE organization_id=? ORDER BY updated_at DESC,id DESC", viewer.OrganizationID)
		return err
	})
	return result(items, err)
}

func pickerMembership(ctx context.Context, r *web.Request) (models.Membership, error) {
	viewer, err := db.SelectOne[models.Membership](ctx, `SELECT id,user_id,role,organization_id FROM memberships WHERE organization_id=? AND user_id=?`, r.PathValue("organization"), models.CurrentUser(r).ID)
	if err != nil {
		return models.Membership{}, err
	}
	if err := auth.Authorize(ctx, policies.ViewOrganization(viewer)); err != nil {
		return models.Membership{}, err
	}
	return viewer, nil
}

func PickerCover(r *web.Request) *web.Response {
	return imageResponse(r, func(ctx context.Context, r *web.Request) (Board, error) {
		viewer, err := pickerMembership(ctx, r)
		if err != nil {
			return Board{}, err
		}
		board, err := db.SelectOne[Board](ctx, "SELECT id,organization_id FROM boards WHERE id=? AND organization_id=?", r.PathValue("board"), viewer.OrganizationID)
		if err != nil {
			return Board{}, err
		}
		return board, auth.Authorize(ctx, policies.ViewBoard(viewer, board.OrganizationID))
	}, "cover", "")
}
