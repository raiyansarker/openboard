package organizations

import (
	"context"
	"strings"
	"unicode/utf8"

	"app/models"
	"github.com/google/uuid"
	"go.laravel.com/db"
	"go.laravel.com/web"
)

type Organization struct {
	ID     string `json:"id"`
	Name   string `json:"name"`
	Role   string `json:"role"`
	Active bool   `json:"active"`
}

func Index(r *web.Request) *web.Response {
	list, err := db.Select[Organization](r, `SELECT o.id,o.name,m.role,m.active
 FROM organizations o JOIN memberships m ON m.organization_id=o.id
 WHERE m.user_id=? ORDER BY o.name,o.id`, models.CurrentUser(r).ID)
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
	user := models.CurrentUser(r).ID
	err := db.Transaction(r, func(ctx context.Context) error {
		// Serialize simultaneous workspace changes even before the first membership.
		if _, err := db.SelectOne[int64](ctx, "SELECT id FROM users WHERE id=? FOR UPDATE", user); err != nil {
			return err
		}
		if _, err := db.Exec(ctx, "UPDATE memberships SET active=false WHERE user_id=? AND active", user); err != nil {
			return err
		}
		if id == "" {
			_, err := db.Exec(ctx, `WITH team AS (INSERT INTO organizations(name) VALUES (?) RETURNING id)
 INSERT INTO memberships (user_id,organization_id,role,active) SELECT ?,id,'owner',true FROM team`, title, user)
			return err
		}
		// A missing target returns an error, rolling back the deactivation too.
		_, err := db.SelectOne[int64](ctx, `UPDATE memberships SET active=true WHERE user_id=? AND organization_id=? RETURNING user_id`, user, id)
		return err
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
