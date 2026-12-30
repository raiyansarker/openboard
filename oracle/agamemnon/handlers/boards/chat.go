package boards

import (
	"context"
	"encoding/json/v2"
	"strings"
	"time"
	"unicode/utf16"

	"app/models"
	"app/notices"
	"app/policies"
	"app/workspace"
	"github.com/coder/websocket"
	"go.laravel.com/auth"
	"go.laravel.com/db"
	"go.laravel.com/str"
)

const chatWindow = 60

type mentionRange struct {
	MemberID string `json:"memberId"`
	Start    int    `json:"start"`
	End      int    `json:"end"`
}

type chatInput struct {
	Type     string         `json:"type"`
	Text     string         `json:"text"`
	Mentions []mentionRange `json:"mentions"`
}

type chatMessage struct {
	ID       string                  `json:"id"`
	MemberID string                  `json:"memberId"`
	Name     string                  `json:"name"`
	Text     string                  `json:"text"`
	Mentions db.JSON[[]mentionRange] `json:"mentions"`
	At       int64                   `json:"at"`
}

// Keep reading control frames even when a receiver is slow. The board loop
// remains the sole owner of database writes for this connection.
func readChat(ctx context.Context, conn *websocket.Conn, incoming chan<- chatInput, cancel context.CancelFunc) {
	defer cancel()
	conn.SetReadLimit(32 << 10)
	var last time.Time
	for {
		kind, data, err := conn.Read(ctx)
		if err != nil {
			return
		}
		if kind != websocket.MessageText {
			continue
		}
		if string(data) == "ping" {
			write, stop := context.WithTimeout(ctx, liveTimeout)
			err = conn.Write(write, websocket.MessageText, []byte("pong"))
			stop()
			if err != nil {
				return
			}
			continue
		}
		if time.Since(last) < 500*time.Millisecond {
			continue
		}
		var msg chatInput
		if json.Unmarshal(data, &msg, json.RejectUnknownMembers(true)) != nil || msg.Type != "chat" || len(msg.Mentions) > 250 {
			continue
		}
		if strings.TrimSpace(msg.Text) == "" || !validTitle(msg.Text, 500) {
			continue
		}
		select {
		case incoming <- msg:
			last = time.Now()
		default:
		}
	}
}

// The editor supplies UTF-16 offsets. Text that no longer identifies the
// selected member remains ordinary text and cannot trigger a notification.
func (msg chatInput) resolve(ctx context.Context, org string) ([]mentionRange, error) {
	valid := []mentionRange{}
	if len(msg.Mentions) == 0 {
		return valid, nil
	}
	ids := make([]string, 0, len(msg.Mentions))
	for _, hit := range msg.Mentions {
		if validID(hit.MemberID) {
			ids = append(ids, hit.MemberID)
		}
	}
	names, err := mentionNames(ctx, org, ids)
	if err != nil {
		return nil, err
	}
	text := utf16.Encode([]rune(msg.Text))
	cursor := 0
	for _, hit := range msg.Mentions {
		name, ok := names[hit.MemberID]
		if !ok || hit.Start < cursor || hit.End <= hit.Start || hit.End > len(text) {
			continue
		}
		if string(utf16.Decode(text[hit.Start:hit.End])) != "@"+name {
			continue
		}
		valid = append(valid, hit)
		cursor = hit.End
	}
	return valid, nil
}

func (s liveSession) postChat(ctx context.Context, msg chatInput, targets inboxes) error {
	return db.Transaction(ctx, func(ctx context.Context) error {
		room, err := s.room(ctx)
		if err != nil {
			return err
		}
		actor := models.Membership{ID: room.MemberID, Role: room.Role, OrganizationID: room.OrganizationID, UserID: room.ViewerID}
		if err := auth.AuthorizeFor(ctx, s.user, policies.SendChat(actor, room.OrganizationID)); err != nil {
			return err
		}
		user, err := db.SelectOne[models.User](ctx, "SELECT name,email FROM users WHERE id=?", actor.UserID)
		if err != nil {
			return err
		}
		mentions, err := msg.resolve(ctx, room.OrganizationID)
		if err != nil {
			return err
		}
		next := room.ChatSequence + 1
		_, err = db.Exec(ctx, `INSERT INTO board_chat(id,board_id,sequence,member_id,name,text,mentions,at) VALUES(?,?,?,?,?,?,?,?)`, str.ULID(), s.board, next, actor.ID, displayName(&user), msg.Text, db.JSON[[]mentionRange]{V: mentions}, time.Now().UnixMilli())
		if err == nil && next > chatWindow {
			_, err = db.Exec(ctx, "DELETE FROM board_chat WHERE board_id=? AND sequence<=?", s.board, next-chatWindow)
		}
		if err != nil {
			return err
		}
		ids := make([]string, 0, len(mentions))
		for _, hit := range mentions {
			ids = append(ids, hit.MemberID)
		}
		return targets.record(ctx, activity{board: s.board, actor: actor.ID, name: displayName(&user), kind: notices.Chat, recipients: ids})
	})
}

func (s liveSession) replayChat(ctx context.Context, conn *websocket.Conn, after, until int64, first bool) error {
	read, stop := context.WithTimeout(ctx, liveTimeout)
	defer stop()
	rows, err := db.Select[chatMessage](read, `SELECT msg.id,msg.member_id,msg.name,msg.text,msg.mentions,msg.at
 FROM board_chat msg JOIN boards b ON b.id=msg.board_id
 JOIN (`+workspace.Current+`) viewer ON viewer.organization_id=b.organization_id
 JOIN board_connections c ON c.board_id=b.id AND c.member_id=viewer.id
 WHERE c.id=? AND c.expires_at>unixepoch() AND viewer.last_activity>?
 AND msg.sequence>? AND msg.sequence<=? ORDER BY msg.sequence`, s.session, s.user.ID, s.connection, time.Now().Add(-s.lifetime), after, until)
	if err != nil {
		return err
	}
	if first || until-after > chatWindow {
		return send(ctx, conn, map[string]any{"type": "chat", "messages": rows})
	}
	for _, row := range rows {
		if err := send(ctx, conn, map[string]any{"type": "chat", "message": row}); err != nil {
			return err
		}
	}
	return nil
}
