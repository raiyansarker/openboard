package notifications

import (
	"app/models"
	"app/policies"
	"app/services"
	"app/workspace"
	"context"
	"go.laravel.com/auth"
	"go.laravel.com/date"
	"go.laravel.com/db"
	"go.laravel.com/routing"
	"go.laravel.com/web"
	"net/url"
	"strings"
)

const pageSize = 25

type notice struct {
	ID        string  `json:"id"`
	BoardID   string  `json:"boardId"`
	BoardName string  `json:"boardName"`
	CardID    *string `json:"cardId"`
	CardTitle *string `json:"cardTitle"`
	Actor     string  `json:"actor"`
	Kind      string  `json:"kind"`
	CreatedAt int64   `json:"createdAt"`
	ReadAt    *int64  `json:"readAt"`
}

type filter struct {
	Member     string  `json:"member"`
	UnreadOnly *bool   `json:"unreadOnly"`
	Before     *int64  `json:"before"`
	BeforeID   *string `json:"beforeId"`
}

func (f filter) valid(r *web.Request) bool {
	q, err := url.ParseQuery(r.URL.RawQuery)
	if err != nil || !routing.ULID(f.Member) || len(q["member"]) != 1 {
		return false
	}
	for _, values := range q {
		if len(values) != 1 {
			return false
		}
	}
	if q.Has("unreadOnly") && f.UnreadOnly == nil {
		return false
	}
	if !q.Has("before") && !q.Has("beforeId") {
		return true
	}
	return f.Before != nil && *f.Before > 0 && f.BeforeID != nil && routing.ULID(*f.BeforeID)
}

func current(ctx context.Context, r *web.Request) (models.Membership, error) {
	viewer, err := db.SelectOne[models.Membership](ctx, "SELECT id,user_id,organization_id,role FROM ("+workspace.Current+") selected", models.CurrentUser(r).ID, workspace.Active(r))
	if err != nil {
		return viewer, err
	}
	return viewer, auth.Authorize(ctx, policies.ViewOrganization(viewer))
}

func scope(ctx context.Context, r *web.Request, member string) (models.Membership, error) {
	me, err := current(ctx, r)
	if err != nil {
		return me, err
	}
	return me, auth.Authorize(ctx, policies.ViewInbox(me, strings.ToLower(member)))
}

func count(ctx context.Context, me models.Membership) (int, error) {
	return db.SelectOne[int](ctx, `SELECT count(*) FROM notifications n JOIN boards b ON b.id=n.board_id
 WHERE n.recipient_id=? AND b.organization_id=? AND n.read_at IS NULL`, me.ID, me.OrganizationID)
}

func Unread(r *web.Request) *web.Response {
	params, err := r.Query[filter]()
	if err != nil || !params.valid(r) {
		return web.Abort(400)
	}
	var n int
	err = db.Transaction(r, func(ctx context.Context) error {
		me, err := scope(ctx, r, params.Member)
		if err != nil {
			return err
		}
		n, err = count(ctx, me)
		return err
	})
	if err != nil {
		return web.Fail(err)
	}
	return web.JSON(n)
}

func Index(r *web.Request) *web.Response {
	params, err := r.Query[filter]()
	if err != nil || !params.valid(r) {
		return web.Abort(400)
	}
	var items []notice
	var unread int
	err = db.Transaction(r, func(ctx context.Context) error {
		me, err := scope(ctx, r, params.Member)
		if err != nil {
			return err
		}
		unread, err = count(ctx, me)
		if err != nil {
			return err
		}
		query := `SELECT n.id,n.board_id,b.title AS board_name,n.card_id,c.title AS card_title,n.actor_name AS actor,n.kind,n.created_at,n.read_at
     FROM notifications n JOIN boards b ON b.id=n.board_id LEFT JOIN cards c ON c.id=n.card_id AND c.board_id=b.id
     WHERE n.recipient_id=? AND b.organization_id=?`
		args := []any{me.ID, me.OrganizationID}
		if params.UnreadOnly != nil && *params.UnreadOnly {
			query += " AND n.read_at IS NULL"
		}
		if params.Before != nil {
			query += " AND (n.created_at,n.id)<(?,?)"
			args = append(args, *params.Before, strings.ToLower(*params.BeforeID))
		}
		items, err = db.Select[notice](ctx, query+" ORDER BY n.created_at DESC,n.id DESC LIMIT ?", append(args, pageSize+1)...)
		return err
	})
	if err != nil {
		return web.Fail(err)
	}
	return web.JSON(map[string]any{"items": items[:min(len(items), pageSize)], "hasMore": len(items) > pageSize, "unread": unread})
}

type selection struct {
	Member  string   `json:"member"`
	IDs     []string `json:"ids"`
	Read    *bool    `json:"read"`
	Through *int64   `json:"through"`
}

func (s selection) valid() bool {
	if !routing.ULID(s.Member) {
		return false
	}
	if s.Through != nil {
		return *s.Through > 0 && s.IDs == nil && s.Read == nil
	}
	if s.Read == nil || len(s.IDs) == 0 || len(s.IDs) > pageSize {
		return false
	}
	for i, id := range s.IDs {
		if !routing.ULID(id) {
			return false
		}
		s.IDs[i] = strings.ToLower(id)
	}
	return true
}

func Mark(r *web.Request) *web.Response {
	input, err := r.JSON[selection]()
	if err != nil || !input.valid() {
		return web.Abort(400)
	}
	err = db.Transaction(r, func(ctx context.Context) error {
		me, err := scope(ctx, r, input.Member)
		if err != nil {
			return err
		}
		now := date.Now(ctx).UnixMilli()
		if input.Through != nil {
			_, err = db.Exec(ctx, `UPDATE notifications SET read_at=? WHERE recipient_id=? AND read_at IS NULL AND created_at<=?`, now, me.ID, *input.Through)
			return err
		}
		var readAt *int64
		if *input.Read {
			readAt = &now
		}
		_, err = db.Exec(ctx, `UPDATE notifications SET read_at=? WHERE recipient_id=? AND id IN (SELECT value FROM json_each(?))`, readAt, me.ID, db.JSON[[]string]{V: input.IDs})
		return err
	})
	if err != nil {
		return web.Fail(err)
	}
	services.From(r).Live.Notify("inbox:" + strings.ToLower(input.Member))
	return web.NoContent()
}
