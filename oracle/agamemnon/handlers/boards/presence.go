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
	member     string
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
		WHERE b.id=? RETURNING id`,
		str.ULID(), s.session, s.user.ID, s.member, s.board)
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
	Agents         string
	AgentExpiry    int64
}

// Tabs merge by member. Agent activity is independent of browser attendance.
// Both access and attendance are read at the same database snapshot.
// A lease is the only proof of attendance: the session that opened it is not
// in the database any more, and a closed tab stops renewing within a minute.
func (s liveSession) room(ctx context.Context) (roomState, error) {
	return db.SelectOne[roomState](ctx, `WITH agents AS (
        SELECT a.id, g.client, m.id AS member_id, a.action, a.card_id,
            CASE WHEN trim(u.name)='' OR lower(trim(u.name))=lower(u.email)
                THEN 'Member' ELSE substr(trim(u.name),1,80) END AS name,
            min(a.expires_at, g.expires_at) AS expiry
        FROM mcp_grants g
        JOIN mcp_sessions a ON a.grant_id=g.id
        JOIN boards target ON target.id=g.board_id
        JOIN memberships m ON m.id=g.member_id AND m.organization_id=target.organization_id
        JOIN users u ON u.id=m.user_id AND u.email=g.email
        WHERE g.board_id=? AND a.expires_at>unixepoch() AND g.expires_at>unixepoch()
        ORDER BY a.id
    )
    SELECT b.revision,b.organization_id,viewer.user_id AS viewer_id,viewer.id AS member_id,viewer.role,
 (SELECT coalesce(max(sequence),0) FROM board_chat WHERE board_id=b.id) AS chat_sequence,
		(SELECT json_group_array(json_object('id',p.id,'name',p.name)) FROM (
			SELECT DISTINCT m.id,CASE WHEN trim(u.name)='' OR lower(trim(u.name))=lower(u.email)
                THEN 'Member' ELSE substr(trim(u.name),1,80) END AS name
			FROM board_connections c
			JOIN memberships m ON m.id=c.member_id
			JOIN users u ON u.id=m.user_id
			WHERE c.board_id=b.id AND m.organization_id=b.organization_id
				AND c.expires_at>unixepoch()
            ORDER BY m.id
		) p) AS people,
        (SELECT json_group_array(json_object('id',id,'memberId',member_id,'name',name,
            'client',client,'action',action,'cardId',card_id)) FROM agents) AS agents,
        (SELECT coalesce(min(expiry),0) FROM agents) AS agent_expiry
		FROM boards b JOIN (`+workspace.Current+`) viewer ON viewer.organization_id=b.organization_id
		JOIN board_connections mine ON mine.board_id=b.id AND mine.member_id=viewer.id
		WHERE mine.id=? AND mine.expires_at>unixepoch()`,
		s.board, s.user.ID, s.member, s.connection)
}
