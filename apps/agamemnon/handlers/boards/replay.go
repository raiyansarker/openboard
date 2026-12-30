package boards

import (
	"context"
	"time"

	"app/workspace"

	"github.com/coder/websocket"
	"go.laravel.com/db"
)

type storedChange struct {
	Revision int64
	Payload  string
}

// A cursor is optional for older revision-only clients. When the client has a
// snapshot, replay contiguous committed deltas or request a complete refresh.
func (s liveSession) reconcile(ctx context.Context, conn *websocket.Conn, cursor *int64, current int64) error {
	if cursor == nil {
		return send(ctx, conn, map[string]any{"type": "revision", "revision": current})
	}
	ready := func() error {
		*cursor = current
		return send(ctx, conn, map[string]any{"type": "ready", "revision": current})
	}
	refresh := func() error {
		*cursor = current
		return send(ctx, conn, map[string]string{"type": "refresh"})
	}
	if *cursor == current {
		return ready()
	}
	if *cursor > current || current-*cursor > historySize {
		return refresh()
	}

	read, cancel := context.WithTimeout(ctx, liveTimeout)
	defer cancel()
	changes, err := db.Select[storedChange](read, `SELECT e.revision,e.payload::text AS payload
		FROM board_events e JOIN boards b ON b.id=e.board_id
		JOIN (`+workspace.Current+`) viewer ON viewer.organization_id=b.organization_id
		JOIN board_connections c ON c.member_id=viewer.id AND c.board_id=b.id
		WHERE c.id=? AND viewer.last_activity>? AND c.expires_at>now()
			AND e.revision>? AND e.revision<=? ORDER BY e.revision`,
		s.session, s.user, s.connection, time.Now().Add(-s.lifetime), *cursor, current)
	if err != nil {
		return err
	}
	if int64(len(changes)) != current-*cursor {
		return refresh()
	}
	for i, item := range changes {
		if item.Revision != *cursor+int64(i)+1 {
			return refresh()
		}
	}
	for _, item := range changes {
		if err := conn.Write(read, websocket.MessageText, []byte(item.Payload)); err != nil {
			return err
		}
	}
	return ready()
}
