package agents

import (
	"context"
	"encoding/json"
	"time"

	"app/handlers/boards"
	"go.laravel.com/db"
	"go.laravel.com/str"
	"go.laravel.com/web"
)

// Normalize the JSON-RPC ID so the notification matches the request even
// when strings use different escapes. A number and a string remain distinct.
func requestHash(raw json.RawMessage) string {
	if len(raw) == 0 {
		return ""
	}
	if raw[0] == '"' {
		var id string
		if json.Unmarshal(raw, &id) != nil {
			return ""
		}
		return digest("s:" + id)
	}
	var id int64
	if raw[0] == 'n' || json.Unmarshal(raw, &id) != nil {
		return ""
	}
	return digest(string(raw))
}

func isWrite(name string) bool {
	switch name {
	case "create_card", "update_card", "move_card", "claim_card", "post_comment", "post_handoff", "report_blocker":
		return true
	}
	return false
}

func (q rpc) beginWrite(ctx context.Context, g grant, session string) (string, error) {
	card, err := boards.PendingAgentWrite(ctx, g.MemberID, g.BoardID, q.Params.Name, q.Params.Arguments, g.permissions())
	if err != nil {
		return "", err
	}
	id, err := db.SelectOne[string](ctx, `INSERT INTO mcp_pending(id,session_id,request_hash,tool,card_id,expires_at,activity_board)
 VALUES(?,?,?,?,nullif(?,''),unixepoch()+12,?)
 ON CONFLICT(session_id) DO UPDATE SET id=excluded.id,request_hash=excluded.request_hash,
 activity_board=excluded.activity_board,tool=excluded.tool,card_id=excluded.card_id,expires_at=excluded.expires_at
 WHERE mcp_pending.expires_at<=unixepoch() RETURNING id`, str.ULID(), session, requestHash(q.ID), q.Params.Name, card, g.BoardID)
	if db.IsNotFound(err) {
		return "", web.Errorf(409, "Another write is pending in this session. Review the board before retrying.")
	}
	return id, err
}

func discardWrite(ctx context.Context, id string) {
	// The request context may have been cancelled. Never clear a newer request.
	cleanup, cancel := context.WithTimeout(context.WithoutCancel(ctx), 2*time.Second)
	defer cancel()
	_, _ = db.Exec(cleanup, "DELETE FROM mcp_pending WHERE id=?", id)
}

func consumeWrite(ctx context.Context, session, pending string) error {
	_, err := db.SelectOne[string](ctx, `DELETE FROM mcp_pending WHERE id=? AND session_id=? AND expires_at>unixepoch() RETURNING id`, pending, session)
	if db.IsNotFound(err) {
		return web.Errorf(409, "Write cancelled or expired. Read the board before retrying.")
	}
	return err
}
