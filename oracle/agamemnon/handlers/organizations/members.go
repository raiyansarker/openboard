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
	Image     *string              `json:"image"`
	OpenCards int                  `json:"openCards"`
	UserID    string               `json:"-"`
	Can       policies.Permissions `json:"can"`
	ID        string               `json:"id"`
	Name      string               `json:"name"`
	Email     string               `json:"email"`
	Role      models.Role          `json:"role"`
}

func Members(r *web.Request) *web.Response {
	org, user := r.PathValue("organization"), models.CurrentUser(r)
	people, err := db.Select[person](r, `WITH work AS (
            SELECT a.value AS member_id,count(*) AS n
            FROM boards b JOIN cards c ON c.board_id=b.id JOIN json_each(c.assignee_ids) a
            WHERE b.organization_id=? AND c.completed=0 AND c.archived_at IS NULL GROUP BY a.value
        )
        SELECT m.id,m.user_id,u.name,u.email,u.image,m.role,coalesce(work.n,0) AS open_cards
        FROM memberships m JOIN users u ON u.id=m.user_id
        LEFT JOIN work ON work.member_id=m.id
        JOIN memberships viewer ON viewer.organization_id=m.organization_id
		WHERE m.organization_id=? AND viewer.user_id=?
		ORDER BY lower(u.name),m.id`, org, org, user.ID)
	if err != nil {
		return web.Fail(err)
	}
	// Derive both sides of each decision from the same roster snapshot.
	var actor models.Membership
	owners := 0
	for _, person := range people {
		if person.UserID == user.ID {
			actor = person.membership(org)
		}
		if person.Role == models.Owner {
			owners++
		}
	}
	if err := auth.Authorize(r, policies.ViewOrganization(actor)); err != nil {
		return web.Fail(err)
	}
	for i := range people {
		target := people[i].membership(org)
		abilities := map[string]auth.Ability[models.User]{
			"remove":    policies.RemoveMember(actor, target),
			"setMember": policies.UpdateMember(actor, target, models.Member),
			"setAdmin":  policies.UpdateMember(actor, target, models.Admin),
			"setOwner":  policies.UpdateMember(actor, target, models.Owner),
		}
		if target.ID == actor.ID {
			abilities["leave"] = policies.LeaveOrganization(actor, owners)
		}
		people[i].Can, err = policies.Evaluate(r, user, abilities)
		if err != nil {
			return web.Fail(err)
		}
	}
	// The work a departure left behind has no member row to count against, so it
	// travels with the roster under a null id and the page can offer it up for
	// review. It carries no name or role, so nothing else reads it.
	former, err := db.SelectOne[int](r, `SELECT count(*) FROM cards c JOIN boards b ON b.id=c.board_id
        WHERE c.completed=0 AND c.archived_at IS NULL AND b.organization_id=? AND EXISTS (SELECT 1 FROM json_each(c.assignee_ids) a
            WHERE NOT EXISTS (SELECT 1 FROM memberships m WHERE m.id=a.value AND m.organization_id=b.organization_id))`, org)
	if err != nil {
		return web.Fail(err)
	}
	rows := make([]any, 0, len(people)+1)
	for _, person := range people {
		rows = append(rows, person)
	}
	if former > 0 {
		rows = append(rows, formerCards{OpenCards: former})
	}
	return web.JSON(rows)
}

// formerCards is the roster entry that counts the open cards whose assignee is
// no longer a member. Its id is null because no membership answers to it.
type formerCards struct {
	OpenCards int     `json:"openCards"`
	ID        *string `json:"id"`
}

func (p person) membership(org string) models.Membership {
	return models.Membership{ID: p.ID, UserID: p.UserID, Role: p.Role, OrganizationID: org}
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

// changeTeamResult is changeTeam for a handler that answers with what it
// changed, so a caller learns the id it just created.
func changeTeamResult[T any](r *web.Request, change func(context.Context, string, models.Membership) (T, error)) *web.Response {
	org := r.PathValue("organization")
	user := models.CurrentUser(r).ID
	var value T
	err := db.Transaction(r, func(ctx context.Context) error {
		actor, err := actorFor(ctx, org, user)
		if err != nil {
			return err
		}
		value, err = change(ctx, org, actor)
		return err
	})
	if err != nil {
		return web.Fail(err)
	}
	services.From(r).Live.Reauthorize()
	return web.JSON(value)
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
