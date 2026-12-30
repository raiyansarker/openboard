package feature_test

import (
	"context"
	"net/http"
	"strings"
	"testing"
	"time"

	"app/handlers/boards"
	"app/tests"
	"github.com/coder/websocket"
	"github.com/coder/websocket/wsjson"
	"go.laravel.com/config"
	"go.laravel.com/laraveltest"
)

type frame struct {
	Type     string              `json:"type"`
	MemberID string              `json:"memberId"`
	Role     string              `json:"role"`
	People   []map[string]string `json:"people"`
	Board    boards.Board        `json:"board"`
	Revision int64               `json:"revision"`
	Change   struct {
		Kind string      `json:"kind"`
		Card boards.Card `json:"card"`
	} `json:"change"`
}

func socketHeaders(t *testing.T, c *laraveltest.Client, origin string) http.Header {
	t.Helper()
	name := config.From(c.Context()).Session.Cookie
	value, ok := c.Client.Cookie(name)
	if !ok {
		t.Fatal("sign-in did not issue a session cookie")
	}
	return http.Header{"Origin": {origin}, "Cookie": {name + "=" + value}}
}

func connect(t *testing.T, c *laraveltest.Client, base, path string) *websocket.Conn {
	t.Helper()
	ctx, cancel := context.WithTimeout(t.Context(), 5*time.Second)
	defer cancel()
	conn, res, err := websocket.Dial(ctx, "ws"+strings.TrimPrefix(base, "http")+path, &websocket.DialOptions{HTTPHeader: socketHeaders(t, c, base)})
	if err != nil {
		if res != nil {
			t.Fatalf("socket HTTP %s, %v", res.Status, err)
		}
		t.Fatal(err)
	}
	t.Cleanup(func() { conn.CloseNow() })
	return conn
}

func readFrame(t *testing.T, conn *websocket.Conn, kind string) frame {
	t.Helper()
	ctx, cancel := context.WithTimeout(t.Context(), 5*time.Second)
	defer cancel()
	var item frame
	if err := wsjson.Read(ctx, conn, &item); err != nil {
		t.Fatalf("waiting for %s, %v", kind, err)
	}
	if item.Type != kind {
		t.Fatalf("expected %s, got %+v", kind, item)
	}
	return item
}

func TestLiveAccessReplayAndAcknowledgments(t *testing.T) {
	c, base := tests.Server(t)
	signIn(t, c, "Athena")
	team := createTeam(t, c, "Olympus")
	view := createBoard(t, c, "kanban")
	path := "/api/boards/" + view.Board.ID
	c.PostJSON(path, payload{"type": "board.rename", "title": "Launch"}).AssertOK()
	socket := connect(t, c, base, path+"/live?since=0")
	access := readFrame(t, socket, "access")
	if access.MemberID != team.MemberID || access.Role != "owner" {
		t.Fatalf("wrong socket access %+v", access)
	}
	people := readFrame(t, socket, "presence").People
	if len(people) != 1 || len(people[0]) != 2 || people[0]["id"] != team.MemberID || people[0]["name"] != "Athena" {
		t.Fatalf("unexpected presence %+v", people)
	}
	replay := readFrame(t, socket, "change")
	if replay.Board.Revision != 1 || replay.Board.Title != "Launch" || replay.Change.Kind != "board.update" {
		t.Fatalf("incorrect replay %+v", replay)
	}
	if readFrame(t, socket, "ready").Revision != 1 {
		t.Fatal("wrong initial cursor")
	}
	ack := c.PostJSON(path, payload{"type": "card.create", "listId": view.Lists[0].ID, "title": "Test replay"}).AssertOK().JSON[frame]()
	update := readFrame(t, socket, "change")
	if ack.Change.Card.ID == "" || ack.Change.Card.ID != update.Change.Card.ID || update.Board.Revision != 2 || readFrame(t, socket, "ready").Revision != 2 {
		t.Fatalf("ack and change disagree %+v %+v", ack, update)
	}
}
