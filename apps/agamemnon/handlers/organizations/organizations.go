package organizations

import (
	"context"
	"strings"
	"unicode/utf8"

	"app/models"
	"app/workspace"
	"github.com/google/uuid"
	"go.laravel.com/db"
	"go.laravel.com/web"
)

type Organization struct {
	ID       string `json:"id"`
	Name     string `json:"name"`
	Role     string `json:"role"`
	MemberID string `json:"memberId"`
	Active   bool   `json:"active"`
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
	if uuid.Validate(id) != nil {
		return web.Abort(404)
	}
	return activate(r, id, "")
}

func activate(r *web.Request, id, title string) *web.Response {
	err := db.Transaction(r, func(ctx context.Context) error {
		if id == "" {
			var err error
			id, err = db.SelectOne[string](ctx, `WITH team AS (INSERT INTO organizations(name) VALUES (?) RETURNING id)
			INSERT INTO memberships (user_id,organization_id,role)
			SELECT ?,id,'owner' FROM team RETURNING organization_id`, title, models.CurrentUser(r).ID)
			if err != nil {
				return err
			}
		}
		return workspace.Activate(ctx, r, id)
	})
	if err != nil {
		return web.Fail(err)
	}
	return web.NoContent()
}

func Rename(r *web.Request) *web.Response {
	id := r.PathValue("organization")
	if uuid.Validate(id) != nil {
		return web.Abort(404)
	}
	title, failure := name(r)
	if failure != nil {
		return failure
	}
	_, err := db.SelectOne[string](r, `UPDATE organizations SET name=? WHERE id=? AND EXISTS (
 SELECT 1 FROM memberships WHERE organization_id=organizations.id AND user_id=? AND role IN ('owner','admin')) RETURNING name`, title, id, models.CurrentUser(r).ID)
	if err != nil {
		return web.Fail(err)
	}
	return web.NoContent()
}
