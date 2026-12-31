package boards

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"net/url"
	"strings"
	"time"

	"app/live"
	"app/models"
	"app/policies"
	"app/services"
	"app/workspace"

	"github.com/coder/websocket"
	"github.com/coder/websocket/wsjson"
	"go.laravel.com/auth"
	"go.laravel.com/db"
	"go.laravel.com/web"
)

const heartbeat = 20 * time.Second
const liveTimeout = 5 * time.Second

func Live(r *web.Request) *web.Response {
	id := strings.ToLower(r.PathValue("board"))
	if !validID(id) {
		return problem(404, "Board not found.")
	}
	if r.Header.Get("Origin") == "" {
		return problem(403, "Missing origin.")
	}
	type query struct {
		Since *int64 `json:"since"`
	}
	params, err := r.Query[query]()
	if err != nil || !optionalQuery(r, "since", params.Since) || (params.Since != nil && *params.Since < 0) {
		return problem(400, "Invalid board revision.")
	}
	if _, err := scoped(r, r); err != nil {
		return result(nil, err)
	}

	actor := liveSession{board: id, user: models.CurrentUser(r), session: r.Session().ID(), member: workspace.Active(r)}
	hub := services.From(r).Live
	// The socket library accepts only the origin that served the page, and it
	// matches a pattern against the request's host, not against a URL. The app
	// runs on its own origin in development, so name that host here.
	options := &websocket.AcceptOptions{}
	if frontend := services.From(r).Frontend; frontend != "" {
		if parsed, err := url.Parse(frontend); err == nil && parsed.Host != "" {
			options.OriginPatterns = []string{parsed.Host}
		} else {
			options.OriginPatterns = []string{frontend}
		}
	}
	return web.WrapHandler(http.HandlerFunc(func(w http.ResponseWriter, req *http.Request) {
		// The default policy accepts only a matching browser origin.
		// Keep Laravel's database scope, but use the socket's own lifetime after hijacking.
		base := db.Writer(context.WithoutCancel(req.Context()))
		conn, err := websocket.Accept(w, req, options)
		if err != nil {
			return
		}
		defer conn.CloseNow()
		ctx, cancel := context.WithCancel(base)
		defer cancel()
		incoming := make(chan chatInput, 1)
		go readChat(ctx, conn, incoming, cancel)
		err = actor.stream(ctx, conn, hub, params.Since, incoming)
		var missing *db.NotFoundError
		var denial *auth.Denial
		if errors.As(err, &missing) || errors.As(err, &denial) {
			conn.Close(websocket.StatusPolicyViolation, "Board access ended")
		} else if err != nil && ctx.Err() == nil {
			conn.Close(websocket.StatusInternalError, "Reconnect to the board")
		}
	}))(r)
}

func (s liveSession) stream(ctx context.Context, conn *websocket.Conn, hub *live.Hub, cursor *int64, incoming <-chan chatInput) error {
	join, cancel := context.WithTimeout(ctx, liveTimeout)
	err := s.join(join)
	cancel()
	if err != nil {
		return err
	}
	wake, unsubscribe := hub.Subscribe(s.board)
	hub.Notify(s.board)
	defer func() {
		unsubscribe()
		s.leave(ctx)
		hub.Notify(s.board)
	}()

	tick := time.NewTicker(heartbeat)
	defer tick.Stop()
	previous := roomState{Revision: -1}
	var expiry <-chan time.Time
	for {
		checkIn := false
		select {
		case <-ctx.Done():
			return ctx.Err()
		case message := <-incoming:
			write, stop := context.WithTimeout(ctx, liveTimeout)
			targets := inboxes{}
			err = s.postChat(write, message, targets)
			stop()
			if err != nil {
				return err
			}
			hub.Notify(s.board)
			continue
		case <-expiry:
			// A short agent visit can end well before the next heartbeat.
			expiry = nil
		case <-wake:
		case <-tick.C:
			checkIn = true
			ping, stop := context.WithTimeout(ctx, liveTimeout)
			err = conn.Ping(ping)
			if err == nil {
				err = s.renew(ping)
			}
			stop()
			if err != nil {
				return err
			}
		}
		read, stop := context.WithTimeout(ctx, liveTimeout)
		next, err := s.room(read)
		stop()
		if err != nil {
			return err
		}

		viewer := models.Membership{ID: next.MemberID, Role: next.Role, UserID: next.ViewerID, OrganizationID: next.OrganizationID}
		if err := auth.AuthorizeFor(ctx, s.user, policies.ViewBoard(viewer, next.OrganizationID)); err != nil {
			return err
		}
		if next.Role != previous.Role || next.MemberID != previous.MemberID {
			access, err := accessFor(ctx, s.user, viewer)
			if err != nil {
				return err
			}
			if err := send(ctx, conn, map[string]any{"type": "access", "memberId": access.ID, "role": access.Role, "can": access.Can}); err != nil {
				return err
			}
		}
		if next.AgentExpiry != previous.AgentExpiry || expiry == nil {
			expiry = nil
			if next.AgentExpiry > 0 {
				expiry = time.After(time.Until(time.Unix(next.AgentExpiry, 0)))
			}
		}
		if next.People != previous.People || next.Agents != previous.Agents {
			if err := send(ctx, conn, map[string]any{
				"type":   "presence",
				"people": json.RawMessage(next.People),
				"agents": json.RawMessage(next.Agents),
			}); err != nil {
				return err
			}
		}
		// Send a browser-visible heartbeat even if the board is idle. Native
		// WebSocket control pings are invisible to the JavaScript client.
		if next.Revision != previous.Revision || (checkIn && cursor != nil) {
			if err := s.reconcile(ctx, conn, cursor, next.Revision); err != nil {
				return err
			}
		}
		if next.ChatSequence > previous.ChatSequence {
			if err := s.replayChat(ctx, conn, previous.ChatSequence, next.ChatSequence, previous.Revision < 0); err != nil {
				return err
			}
		}
		previous = next
	}
}

func send(ctx context.Context, conn *websocket.Conn, message any) error {
	send, stop := context.WithTimeout(ctx, liveTimeout)
	defer stop()
	return wsjson.Write(send, conn, message)
}
