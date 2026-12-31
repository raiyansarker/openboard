package organizations

import (
	"context"
	"regexp"
	"strings"
	"unicode/utf8"

	"app/media"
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
	Slug     string               `json:"slug"`
	Logo     *string              `json:"logo"`
	Members  int                  `json:"members"`
	Boards   int                  `json:"boards"`
	Can      policies.Permissions `json:"can"`
	ID       string               `json:"id"`
	Name     string               `json:"name"`
	Role     models.Role          `json:"role"`
	MemberID string               `json:"memberId"`
	Active   bool                 `json:"active"`
}

func Index(r *web.Request) *web.Response {
	user := models.CurrentUser(r).ID
	list, err := db.Select[Organization](r, `SELECT o.id,o.name,o.slug,o.logo,m.id AS member_id,m.role,
  (SELECT count(*) FROM memberships WHERE organization_id=o.id) AS members,
  (SELECT count(*) FROM boards WHERE organization_id=o.id) AS boards,
	  m.id=(SELECT id FROM (`+workspace.Current+`) selected) AS active
	  FROM organizations o JOIN memberships m ON m.organization_id=o.id
	  WHERE m.user_id=? ORDER BY o.name,o.id`, user, workspace.Active(r), user)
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

type profile struct {
	Name string       `json:"name"`
	Slug *string      `json:"slug"`
	Logo media.Avatar `json:"logo"`
}

var handle = regexp.MustCompile("^[a-z0-9]+(-[a-z0-9]+)*$")

func settings(r *web.Request) (profile, *web.Response) {
	data, err := r.JSON[profile]()
	if err != nil {
		return profile{}, web.Fail(err)
	}
	data.Name = strings.TrimSpace(data.Name)
	if data.Name == "" || utf8.RuneCountInString(data.Name) > 100 || strings.ContainsRune(data.Name, 0) {
		return profile{}, web.JSON(map[string]string{"error": "Enter an organization name of 1 to 100 characters."}).WithStatus(400)
	}
	if data.Slug != nil && (len(*data.Slug) > 48 || !handle.MatchString(*data.Slug)) {
		return profile{}, web.JSON(map[string]string{"error": "Use lowercase letters, numbers and single hyphens in the handle."}).WithStatus(400)
	}
	return data, nil
}

func Store(r *web.Request) *web.Response {
	data, failure := settings(r)
	if failure != nil {
		return failure
	}
	return activate(r, "", data)
}

func Switch(r *web.Request) *web.Response {
	return activate(r, r.PathValue("organization"), profile{})
}

func activate(r *web.Request, id string, data profile) *web.Response {
	err := db.Transaction(r, func(ctx context.Context) error {
		if id == "" {
			id = str.ULID()
			logo, err := media.Save(ctx, id, data.Logo)
			if err != nil {
				return err
			}
			if _, err := db.Exec(ctx, "INSERT INTO organizations(id,name,slug,logo) VALUES (?,?,coalesce(?,?),?)", id, data.Name, data.Slug, id, logo); err != nil {
				return err
			}
			_, err = db.Exec(ctx, `INSERT INTO memberships(id,user_id,organization_id,role)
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
	if db.IsUniqueViolation(err) {
		return web.JSON(map[string]string{"error": "That organization handle is taken.", "code": "ORGANIZATION_ALREADY_EXISTS"}).WithStatus(409)
	}
	if err != nil {
		return web.Fail(err)
	}
	services.From(r).Live.Reauthorize()
	return web.NoContent()
}

func Rename(r *web.Request) *web.Response {
	data, failure := settings(r)
	if failure != nil {
		return failure
	}
	return changeTeam(r, func(ctx context.Context, org string, actor models.Membership) error {
		if err := auth.Authorize(ctx, policies.UpdateOrganization(actor)); err != nil {
			return err
		}
		logo, err := media.Save(ctx, org, data.Logo)
		if err != nil {
			return err
		}
		_, err = db.Exec(ctx, `UPDATE organizations SET name=?,slug=coalesce(?,slug),logo=CASE WHEN ? THEN ? ELSE logo END WHERE id=?`, data.Name, data.Slug, data.Logo.Set, logo, org)
		if db.IsUniqueViolation(err) {
			return web.Errorf(409, "That organization handle is taken. Try another one.")
		}
		return err
	})
}
