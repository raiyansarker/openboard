package boards

import (
	"context"
	"time"

	"app/models"
	"app/workspace"

	"go.laravel.com/db"
	"go.laravel.com/str"
)

type liveSession struct {
	board      string
	session    string
	user       *models.User
	lifetime   time.Duration
	connection string
}

// Only a live session in the selected organization can claim a connection.
// Each tab gets its own lease so closing one tab cannot remove another.
func (s *liveSession) join(ctx context.Context) error {
	_, err := db.Exec(ctx, "DELETE FROM board_connections WHERE expires_at<=unixepoch()")
	if err != nil {
		return err
	}
	s.connection, err = db.SelectOne[string](ctx, `INSERT INTO board_connections(id,board_id,member_id,session_id,expires_at)
		SELECT ?,b.id,m.id,?,unixepoch()+60 FROM boards b
		JOIN (`+workspace.Current+`) m ON m.organization_id=b.organization_id
		WHERE b.id=? AND m.last_activity>? RETURNING id`,
		str.ULID(), s.session, s.session, s.user.ID, s.board, time.Now().Add(-s.lifetime))
	return err
}

func (s liveSession) renew(ctx context.Context) error {
	_, err := db.SelectOne[string](ctx, `UPDATE board_connections SET expires_at=unixepoch()+60
		WHERE id=? AND expires_at>unixepoch() RETURNING id`, s.connection)
	return err
}

func (s liveSession) leave(ctx context.Context) {
	// The WebSocket's read context is normally cancelled by now.
	cleanup, cancel := context.WithTimeout(context.WithoutCancel(ctx), 2*time.Second)
	defer cancel()
	// If the database is unavailable, expiry removes the socket from presence.
	_, _ = db.Exec(cleanup, "DELETE FROM board_connections WHERE id=?", s.connection)
}

type roomState struct {
	ChatSequence   int64
	Revision       int64
	MemberID       string
	Role           models.Role
	OrganizationID string
	ViewerID       string
	People         string
}

// Read only names and membership IDs. A user's browser tabs share one person.
// Both access and attendance are read at the same database snapshot.
func (s liveSession) room(ctx context.Context) (roomState, error) {
	cutoff := time.Now().Add(-s.lifetime)
	return db.SelectOne[roomState](ctx, `SELECT b.revision,b.organization_id,viewer.user_id AS viewer_id,viewer.id AS member_id,viewer.role,
 (SELECT coalesce(max(sequence),0) FROM board_chat WHERE board_id=b.id) AS chat_sequence,
		(SELECT json_group_array(json_object('id',p.id,'name',p.name)) FROM (
			SELECT DISTINCT m.id,CASE WHEN trim(u.name)='' OR lower(trim(u.name))=lower(u.email)
                THEN 'Member' ELSE substr(trim(u.name),1,80) END AS name
			FROM board_connections c
			JOIN memberships m ON m.id=c.member_id
			JOIN sessions other ON other.id=c.session_id AND other.user_id=m.user_id
			JOIN users u ON u.id=m.user_id
			WHERE c.board_id=b.id AND m.organization_id=b.organization_id
				AND c.expires_at>unixepoch() AND other.last_activity>?
				AND (other.active_membership_id IS NULL OR other.active_membership_id=m.id)
            ORDER BY m.id
		) p) AS people
		FROM boards b JOIN (`+workspace.Current+`) viewer ON viewer.organization_id=b.organization_id
		JOIN board_connections mine ON mine.board_id=b.id AND mine.member_id=viewer.id
		WHERE mine.id=? AND mine.expires_at>unixepoch() AND viewer.last_activity>?`,
		cutoff, s.session, s.user.ID, s.connection, cutoff)
}
