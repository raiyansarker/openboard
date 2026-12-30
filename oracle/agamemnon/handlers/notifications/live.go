package notifications

import (
	"context"
	"errors"
	"net/http"
	"strings"
	"time"

	"app/models"
	"app/policies"
	"app/services"
	"app/workspace"
	"github.com/coder/websocket"
	"go.laravel.com/auth"
	"go.laravel.com/config"
	"go.laravel.com/db"
	"go.laravel.com/web"
)

// Only signal invalidations. Titles, names and message counts are always
// read through the authenticated inbox endpoint.
func Live(r *web.Request) *web.Response {
	if r.Header.Get("Origin") == "" {
		return web.Abort(403)
	}
	query, err := r.Query[filter]()
	if err != nil || !query.valid(r) {
		return web.Abort(400)
	}
	member := strings.ToLower(query.Member)
	if _, err := scope(r, r, member); err != nil {
		return web.Fail(err)
	}
	user := models.CurrentUser(r)
	session := r.Session().ID()
	lifetime := config.From(r).Session.Lifetime
	hub := services.From(r).Live
	return web.WrapHandler(http.HandlerFunc(func(w http.ResponseWriter, req *http.Request) {
		conn, err := websocket.Accept(w, req, nil)
		if err != nil {
			return
		}
		defer conn.CloseNow()
		ctx := conn.CloseRead(db.Writer(context.WithoutCancel(req.Context())))
		wake, unsubscribe := hub.Subscribe("inbox:" + member)
		defer unsubscribe()
		tick := time.NewTicker(15 * time.Second)
		defer tick.Stop()
		var last int64
		for {
			signal := false
			select {
			case <-ctx.Done():
				return
			case <-wake:
				signal = true
			case <-tick.C:
			}
			read, stop := context.WithTimeout(ctx, 5*time.Second)
			state, err := db.SelectOne[struct {
				ID, UserID, OrganizationID string
				Role                       models.Role
				InboxVersion               int64
			}](read, `SELECT m.id,m.user_id,m.organization_id,m.role,m.inbox_version FROM memberships m
     JOIN (`+workspace.Current+`) me ON me.id=m.id WHERE me.last_activity>?`, session, user.ID, time.Now().Add(-lifetime))
			stop()
			if err == nil {
				actor := models.Membership{ID: state.ID, UserID: state.UserID, OrganizationID: state.OrganizationID, Role: state.Role}
				err = auth.AuthorizeFor(ctx, user, policies.ViewInbox(actor, member))
			}
			if err != nil {
				var missing *db.NotFoundError
				var denied *auth.Denial
				if errors.As(err, &missing) || errors.As(err, &denied) {
					conn.Close(websocket.StatusPolicyViolation, "Inbox access ended")
				}
				return
			}
			message := "pong"
			if signal || last != state.InboxVersion {
				message = "changed"
			}
			last = state.InboxVersion
			write, cancel := context.WithTimeout(ctx, 5*time.Second)
			err = conn.Write(write, websocket.MessageText, []byte(message))
			cancel()
			if err != nil {
				return
			}
		}
	}))(r)
}
