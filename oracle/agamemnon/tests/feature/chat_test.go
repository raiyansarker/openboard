package feature_test

import (
	"context"
	"strings"
	"testing"
	"time"

	"app/tests"
	"github.com/coder/websocket"
	"github.com/coder/websocket/wsjson"
	"go.laravel.com/db"
	"go.laravel.com/routing"
	"go.laravel.com/str"
)

type message struct {
	ID       string `json:"id"`
	Name     string `json:"name"`
	MemberID string `json:"memberId"`
	Text     string `json:"text"`
	Mentions []struct {
		MemberID string `json:"memberId"`
		Start    int    `json:"start"`
		End      int    `json:"end"`
	} `json:"mentions"`
}

func ready(t *testing.T, conn *websocket.Conn) {
	t.Helper()
	readFrame(t, conn, "access")
	readFrame(t, conn, "presence")
	readFrame(t, conn, "ready")
}
func chatFrame(t *testing.T, conn *websocket.Conn) (message, []message) {
	t.Helper()
	var reply struct {
		Type     string    `json:"type"`
		Message  message   `json:"message"`
		Messages []message `json:"messages"`
	}
	ctx, cancel := context.WithTimeout(t.Context(), 5*time.Second)
	defer cancel()
	if err := wsjson.Read(ctx, conn, &reply); err != nil || reply.Type != "chat" {
		t.Fatalf("chat: %s %v", reply.Type, err)
	}
	return reply.Message, reply.Messages
}

func TestBoardChatHeartbeatIdentityMentionsAndReconnect(t *testing.T) {
	c, base := tests.Server(t)
	signIn(t, c, "Athena")
	team := createTeam(t, c, "Olympus")
	peer, other := join(t, c, team, "Hector", "member")
	view := createBoard(t, c, "blank")
	path := "/api/boards/" + view.Board.ID + "/live?since=0"
	first := connect(t, c, base, path)
	ready(t, first)
	second := connect(t, peer, base, path)
	ready(t, second)
	readFrame(t, first, "presence")
	ctx, cancel := context.WithTimeout(t.Context(), 5*time.Second)
	defer cancel()
	if err := first.Write(ctx, websocket.MessageText, []byte("ping")); err != nil {
		t.Fatal(err)
	}
	if typ, body, err := first.Read(ctx); err != nil || typ != websocket.MessageText || string(body) != "pong" {
		t.Fatalf("heartbeat: %q, %v", body, err)
	}
	for _, cmd := range []payload{
		{"type": "board.delete"},
		{"type": "chat", "name": "Hector", "text": "Spoof"},
		{"type": "chat", "text": strings.Repeat("a", 501)},
		{"type": "chat", "text": "   "},
		{"type": "chat", "text": "🦉 @Hector @Other", "mentions": []payload{{"memberId": other.MemberID, "start": 3, "end": 10}, {"memberId": other.MemberID, "start": 3, "end": 10}, {"memberId": team.MemberID, "start": 11, "end": 17}, {"memberId": str.ULID(), "start": 11, "end": 17}}},
	} {
		if err := wsjson.Write(ctx, first, cmd); err != nil {
			t.Fatal(err)
		}
	}
	echo, _ := chatFrame(t, first)
	broadcast, _ := chatFrame(t, second)
	if !routing.ULID(echo.ID) || echo.ID != broadcast.ID || echo.MemberID != team.MemberID || echo.Name != "Athena" || echo.Text != "🦉 @Hector @Other" || len(echo.Mentions) != 1 || echo.Mentions[0].MemberID != other.MemberID || echo.Mentions[0].Start != 3 {
		t.Fatalf("unexpected chat frame %+v", echo)
	}
	peer.GetJSON("/api/notifications?member=" + other.MemberID).AssertOK().AssertJSON(payload{"unread": 1, "items": []payload{{"kind": "chat", "actor": "Athena"}}})
	third := connect(t, c, base, path)
	ready(t, third)
	_, history := chatFrame(t, third)
	if len(history) != 1 || history[0].ID != echo.ID {
		t.Fatalf("unexpected history %+v", history)
	}
	c.AssertDatabaseCount("board_events", 0).AssertDatabaseCount("board_chat", 1)
	c.DeleteJSON("/api/organizations/" + team.ID + "/members/" + other.MemberID).AssertNoContent()
	closedForPolicy(t, second)
	readFrame(t, first, "presence")
	c.PostJSON("/api/boards/"+view.Board.ID, payload{"type": "board.delete"}).AssertOK()
	c.AssertDatabaseCount("board_chat", 0)
}

func TestChatWindowIsBoardScopedAndBounded(t *testing.T) {
	c, base := tests.Server(t)
	signIn(t, c, "Athena")
	team := createTeam(t, c, "Olympus")
	board := createBoard(t, c, "blank").Board.ID
	other := createBoard(t, c, "blank").Board.ID
	for i := 1; i <= 60; i++ {
		if _, err := db.Exec(c.Context(), `INSERT INTO board_chat(id,board_id,member_id,name,text,sequence,mentions,at)
      VALUES (?,?,?,'Athena','Earlier',?,'[]',0)`, str.ULID(), board, team.MemberID, i); err != nil {
			t.Fatal(err)
		}
	}
	socket := connect(t, c, base, "/api/boards/"+board+"/live?since=0")
	ready(t, socket)
	_, history := chatFrame(t, socket)
	if len(history) != 60 {
		t.Fatalf("history length %d", len(history))
	}
	if err := wsjson.Write(t.Context(), socket, payload{"type": "chat", "text": "Latest"}); err != nil {
		t.Fatal(err)
	}
	frame, _ := chatFrame(t, socket)
	if frame.Text != "Latest" {
		t.Fatalf("wrong message %+v", frame)
	}
	c.AssertDatabaseCount("board_chat", 60)
	otherSocket := connect(t, c, base, "/api/boards/"+other+"/live?since=0")
	ready(t, otherSocket)
	if err := wsjson.Write(t.Context(), otherSocket, payload{"type": "chat", "text": "Separate"}); err != nil {
		t.Fatal(err)
	}
	frame, _ = chatFrame(t, otherSocket)
	if frame.Text != "Separate" {
		t.Fatal("board chat leaked")
	}
}
