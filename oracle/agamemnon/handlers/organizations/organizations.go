package organizations

import (
	"context"
	"strings"
	"unicode/utf8"

	"app/models"
	"app/policies"
	"app/services"
	"app/workspace"
	"go.laravel.com/auth"
	"go.laravel.com/db"
	"go.laravel.com/str"
	"go.laravel.com/web"
)

type Organization struct {
	Can      policies.Permissions `json:"can"`
	ID       string               `json:"id"`
	Name     string               `json:"name"`
	Role     models.Role          `json:"role"`
	MemberID string               `json:"memberId"`
	Active   bool                 `json:"active"`
}

func Index(r *web.Request) *web.Response {
	user := models.CurrentUser(r).ID
	list, err := db.Select[Organization](r, `SELECT o.id,o.name,m.id AS member_id,m.role,
	  m.id=(SELECT id FROM (`+workspace.Current+`) selected) AS active
	  FROM organizations o JOIN memberships m ON m.organization_id=o.id
	  WHERE m.user_id=? ORDER BY o.name,o.id`, r.Session().ID(), user, user)
	if err != nil {
		return web.Fail(err)
	}
	if list == nil {
		list = []Organization{}
	}
	for i := range list {
		org := &list[i]
		actor := models.Membership{ID: org.MemberID, Role: org.Role, UserID: user, OrganizationID: org.ID}
		org.Can, err = policies.Evaluate(r, models.CurrentUser(r), map[string]auth.Ability[models.User]{
			"rename":           policies.UpdateOrganization(actor),
			"viewInvitations":  policies.ViewInvitations(actor),
			"inviteMember":     policies.InviteMember(actor, models.Member),
			"inviteAdmin":      policies.InviteMember(actor, models.Admin),
			"revokeInvitation": policies.RevokeInvitation(actor),
			"createBoard":      policies.CreateBoard(actor),
		})
		if err != nil {
			return web.Fail(err)
		}
	}
	return web.JSON(list)
}

func name(r *web.Request) (string, *web.Response) {
	type input struct {
		Name string `json:"name"`
	}
	data, err := r.Bind[input]()
	if err != nil {
		return "", web.Fail(err)
	}
	value := strings.TrimSpace(data.Name)
	if value == "" || utf8.RuneCountInString(value) > 100 || strings.ContainsRune(value, 0) {
		return "", web.JSON(map[string]string{"error": "Enter an organization name of 1 to 100 characters."}).WithStatus(400)
	}
	return value, nil
}

func Store(r *web.Request) *web.Response {
	title, failure := name(r)
	if failure != nil {
		return failure
	}
	return activate(r, "", title)
}

func Switch(r *web.Request) *web.Response {
	id := r.PathValue("organization")
	return activate(r, id, "")
}

func activate(r *web.Request, id, title string) *web.Response {
	err := db.Transaction(r, func(ctx context.Context) error {
		if id == "" {
			id = str.ULID()
			if _, err := db.Exec(ctx, "INSERT INTO organizations(id,name) VALUES (?,?)", id, title); err != nil {
				return err
			}
			_, err := db.Exec(ctx, `INSERT INTO memberships(id,user_id,organization_id,role)
                VALUES (?,?,?,'owner')`, str.ULID(), models.CurrentUser(r).ID, id)
			if err != nil {
				return err
			}
		}
		actor, err := actorFor(ctx, id, models.CurrentUser(r).ID)
		if err != nil {
			return err
		}
		if err := auth.Authorize(ctx, policies.ViewOrganization(actor)); err != nil {
			return err
		}
		return workspace.Activate(ctx, r, id)
	})
	if err != nil {
		return web.Fail(err)
	}
	services.From(r).Live.Reauthorize()
	return web.NoContent()
}

func Rename(r *web.Request) *web.Response {
	title, failure := name(r)
	if failure != nil {
		return failure
	}
	return changeTeam(r, func(ctx context.Context, org string, actor models.Membership) error {
		if err := auth.Authorize(ctx, policies.UpdateOrganization(actor)); err != nil {
			return err
		}
		_, err := db.Exec(ctx, "UPDATE organizations SET name=? WHERE id=?", title, org)
		return err
	})
}
