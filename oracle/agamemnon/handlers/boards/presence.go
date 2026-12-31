package boards

import (
	"context"
	"time"

	"app/models"
	"app/services"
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
	svc := services.From(ctx)
	return db.SelectOne[roomState](ctx, `WITH agents AS (
        SELECT a.id, g.client, m.id AS member_id,
            CASE WHEN p.id IS NULL THEN a.action
              WHEN p.tool IN ('create_card','update_card') THEN 'editing' ELSE 'coordinating' END AS action,
            coalesce(p.tool,a.activity_tool) AS activity_tool,
            CASE WHEN p.id IS NOT NULL THEN p.card_id ELSE a.card_id END AS card_id,
            CASE WHEN p.id IS NULL THEN 'false' ELSE 'true' END AS pending,
            CASE WHEN trim(u.name)='' OR lower(trim(u.name))=lower(u.email)
                THEN 'Member' ELSE substr(trim(u.name),1,80) END AS name,
            min(coalesce(p.expires_at,a.expires_at),g.expires_at,g.access_until,a.session_until) AS expiry
        FROM mcp_grants g
        JOIN mcp_clients app ON app.id=g.client_id AND app.name=g.client
        JOIN mcp_sessions a ON a.grant_id=g.id
        LEFT JOIN mcp_pending p ON p.session_id=a.id AND p.expires_at>unixepoch()
        JOIN boards target ON target.id=coalesce(p.activity_board,a.activity_board,g.board_id)
        JOIN memberships m ON m.id=g.member_id AND m.organization_id=target.organization_id
        JOIN users u ON u.id=m.user_id AND u.email=g.email
        WHERE target.id=? AND g.resource=? AND expiry>unixepoch()
        AND ((app.publisher IS NULL AND ?=0) OR EXISTS(
          SELECT 1 FROM json_each(?) WHERE key=app.publisher AND value=app.publisher_key))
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
            'client',client,'action',action,'tool',activity_tool,'cardId',card_id,'pending',json(pending))) FROM agents) AS agents,
        (SELECT coalesce(min(expiry),0) FROM agents) AS agent_expiry
		FROM boards b JOIN (`+workspace.Current+`) viewer ON viewer.organization_id=b.organization_id
		JOIN board_connections mine ON mine.board_id=b.id AND mine.member_id=viewer.id
		WHERE mine.id=? AND mine.expires_at>unixepoch()`,
		s.board, svc.MCPOrigin+"/mcp", svc.RequirePublisher, db.JSON[map[string]string]{V: svc.Publishers}, s.user.ID, s.member, s.connection)
}
