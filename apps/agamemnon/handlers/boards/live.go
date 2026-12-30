package boards

import (
	"app/services"
	"context"
	"errors"
	"net/http"
	"time"

	"app/models"
	"app/workspace"
	"github.com/coder/websocket"
	"github.com/coder/websocket/wsjson"
	"go.laravel.com/config"
	"go.laravel.com/db"
	"go.laravel.com/web"
)

func Live(r *web.Request) *web.Response {
	id := r.PathValue("board")
	if !validID(id) {
		return problem(404, "Board not found.")
	}
	if r.Header.Get("Origin") == "" {
		return problem(403, "Missing origin.")
	}
	if _, err := scoped(r, r, ""); err != nil {
		return result(nil, err)
	}
	user := models.CurrentUser(r).ID
	sessionID := r.Session().ID()
	lifetime := config.From(r).Session.Lifetime
	return web.WrapHandler(http.HandlerFunc(func(w http.ResponseWriter, req *http.Request) {
		// Accept enforces same-origin WebSocket requests by default.
		conn, err := websocket.Accept(w, req, nil)
		if err != nil {
			return
		}
		defer conn.CloseNow()
		ctx := conn.CloseRead(req.Context())
		wake, leave := services.From(req.Context()).Live.Subscribe(id)
		defer leave()
		tick := time.NewTicker(20 * time.Second)
		defer tick.Stop()
		var last int64 = -1
		for {
			select {
			case <-ctx.Done():
				return
			case <-wake:
			case <-tick.C:
				ping, cancel := context.WithTimeout(ctx, 5*time.Second)
				err = conn.Ping(ping)
				cancel()
				if err != nil {
					return
				}
			}
			read, cancel := context.WithTimeout(ctx, 5*time.Second)
			revision, err := db.SelectOne[int64](read, `SELECT b.revision FROM boards b
 JOIN (`+workspace.Current+`) active ON active.organization_id=b.organization_id
 WHERE b.id=? AND active.last_activity>?`, sessionID, user, id, time.Now().Add(-lifetime))
			cancel()
			if err != nil {
				var missing *db.NotFoundError
				if errors.As(err, &missing) {
					conn.Close(websocket.StatusPolicyViolation, "Session or membership expired")
				}
				return
			}
			if revision == last {
				continue
			}
			send, stop := context.WithTimeout(ctx, 5*time.Second)
			err = wsjson.Write(send, conn, map[string]any{"type": "revision", "revision": revision})
			stop()
			if err != nil {
				return
			}
			last = revision
		}
	}))(r)
}
