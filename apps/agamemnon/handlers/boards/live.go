package boards

import (
	"context"
	"errors"
	"net/http"
	"sync"
	"time"

	"app/models"
	"github.com/coder/websocket"
	"github.com/coder/websocket/wsjson"
	"go.laravel.com/config"
	"go.laravel.com/db"
	"go.laravel.com/web"
)

// A notification only prompts a fresh authorized revision read. Coalesce bursts
// for slow connections. The heartbeat also catches commits from other processes.
var subscriptions = struct {
	sync.Mutex
	rooms map[string]map[chan struct{}]bool
}{rooms: make(map[string]map[chan struct{}]bool)}

func subscribe(id string) (chan struct{}, func()) {
	subscriptions.Lock()
	defer subscriptions.Unlock()
	room := subscriptions.rooms[id]
	if room == nil {
		room = make(map[chan struct{}]bool)
		subscriptions.rooms[id] = room
	}
	wake := make(chan struct{}, 1)
	room[wake] = true
	wake <- struct{}{}
	return wake, func() {
		subscriptions.Lock()
		defer subscriptions.Unlock()
		delete(room, wake)
		if len(room) == 0 {
			delete(subscriptions.rooms, id)
		}
	}
}

func notify(id string) {
	subscriptions.Lock()
	defer subscriptions.Unlock()
	for wake := range subscriptions.rooms[id] {
		select {
		case wake <- struct{}{}:
		default:
		}
	}
}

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
		wake, leave := subscribe(id)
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
 JOIN memberships m ON m.organization_id=b.organization_id AND m.active
 JOIN sessions s ON s.user_id=m.user_id
 WHERE b.id=? AND m.user_id=? AND s.id=? AND s.last_activity>?`, id, user, sessionID, time.Now().Add(-lifetime))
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
