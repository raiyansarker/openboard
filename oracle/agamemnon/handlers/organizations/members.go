package organizations

import (
	"context"
	"net/http"

	"app/models"
	"app/policies"
	"app/services"

	"go.laravel.com/auth"
	"go.laravel.com/db"
	"go.laravel.com/web"
)

type person struct {
	ID    string      `json:"id"`
	Name  string      `json:"name"`
	Email string      `json:"email"`
	Role  models.Role `json:"role"`
}

func Members(r *web.Request) *web.Response {
	actor, err := actorFor(r, r.PathValue("organization"), models.CurrentUser(r).ID)
	if err != nil {
		return web.Fail(err)
	}
	if err := auth.Authorize(r, policies.ViewOrganization(actor)); err != nil {
		return web.Fail(err)
	}
	people, err := db.Select[person](r, `SELECT m.id,u.name,u.email,m.role
		FROM memberships m JOIN users u ON u.id=m.user_id
		JOIN memberships viewer ON viewer.organization_id=m.organization_id
		WHERE m.organization_id=? AND viewer.user_id=?
		ORDER BY lower(u.name),m.id`, r.PathValue("organization"), models.CurrentUser(r).ID)
	if err != nil {
		return web.Fail(err)
	}
	if len(people) == 0 {
		return web.Abort(http.StatusNotFound)
	}
	return web.JSON(people)
}

func actorFor(ctx context.Context, org string, user string) (models.Membership, error) {
	return db.SelectOne[models.Membership](ctx, `SELECT id,user_id,organization_id,role FROM memberships
		WHERE organization_id=? AND user_id=?`, org, user)
}

func changeTeam(r *web.Request, change func(context.Context, string, models.Membership) error) *web.Response {
	org := r.PathValue("organization")
	user := models.CurrentUser(r).ID
	err := db.Transaction(r, func(ctx context.Context) error {
		// The SQLite driver begins an immediate transaction. Read the
		// current role only after we have acquired the write lock.
		actor, err := actorFor(ctx, org, user)
		if err != nil {
			return err
		}
		return change(ctx, org, actor)
	})
	if err != nil {
		return web.Fail(err)
	}
	services.From(r).Live.Reauthorize()
	return web.NoContent()
}

func SetRole(r *web.Request) *web.Response {
	type input struct {
		Role models.Role `json:"role"`
	}
	form, err := r.Bind[input]()
	if err != nil {
		return web.Fail(err)
	}
	if !form.Role.Valid() {
		return web.Abort(http.StatusBadRequest)
	}
	return editMember(r, form.Role)
}

func Remove(r *web.Request) *web.Response { return editMember(r, "") }

func editMember(r *web.Request, next models.Role) *web.Response {
	return changeTeam(r, func(ctx context.Context, org string, actor models.Membership) error {
		target, err := db.SelectOne[models.Membership](ctx, `SELECT id,user_id,organization_id,role FROM memberships
			WHERE organization_id=? AND id=?`, org, r.PathValue("member"))
		if err != nil {
			return err
		}
		if next == "" {
			if err := auth.Authorize(ctx, policies.RemoveMember(actor, target)); err != nil {
				return err
			}
			return remove(ctx, org, target.ID)
		}
		if err := auth.Authorize(ctx, policies.UpdateMember(actor, target, next)); err != nil {
			return err
		}
		_, err = db.Exec(ctx, "UPDATE memberships SET role=? WHERE organization_id=? AND id=?", next, org, target.ID)
		return err
	})
}

func remove(ctx context.Context, org, id string) error {
	_, err := db.Exec(ctx, "DELETE FROM memberships WHERE organization_id=? AND id=?", org, id)
	return err
}

func Leave(r *web.Request) *web.Response {
	return changeTeam(r, func(ctx context.Context, org string, actor models.Membership) error {
		owners, err := db.SelectOne[int](ctx, "SELECT count(*) FROM memberships WHERE organization_id=? AND role='owner'", org)
		if err != nil {
			return err
		}
		if err := auth.Authorize(ctx, policies.LeaveOrganization(actor, owners)); err != nil {
			return err
		}
		return remove(ctx, org, actor.ID)
	})
}
