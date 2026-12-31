package feature_test

import (
	"context"
	"net/http"
	"strings"
	"testing"
	"time"

	"app/handlers/boards"
	"app/services"
	"app/tests"
	"github.com/coder/websocket"
	"github.com/coder/websocket/wsjson"
	"go.laravel.com/config"
	"go.laravel.com/db"
	"go.laravel.com/laraveltest"
	"go.laravel.com/str"
)

type frame struct {
	Can      map[string]bool     `json:"can"`
	Type     string              `json:"type"`
	MemberID string              `json:"memberId"`
	Role     string              `json:"role"`
	People   []map[string]string `json:"people"`
	Agents   []map[string]any    `json:"agents"`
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

func closedForPolicy(t *testing.T, conn *websocket.Conn) {
	t.Helper()
	ctx, cancel := context.WithTimeout(t.Context(), 5*time.Second)
	defer cancel()
	if _, _, err := conn.Read(ctx); websocket.CloseStatus(err) != websocket.StatusPolicyViolation {
		t.Fatalf("expected access revocation, got %v", err)
	}
}

func TestPresenceDeduplicatesTabsAndRevokesRemovedMembers(t *testing.T) {
	owner, base := tests.Server(t)
	signIn(t, owner, "Athena")
	team := createTeam(t, owner, "Olympus")
	peer, member := join(t, owner, team, "Hector", "member")
	view := createBoard(t, owner, "blank")
	path := "/api/boards/" + view.Board.ID + "/live?since=0"
	first := connect(t, owner, base, path)
	readFrame(t, first, "access")
	readFrame(t, first, "presence")
	readFrame(t, first, "ready")
	second := connect(t, owner, base, path)
	readFrame(t, second, "access")
	if people := readFrame(t, second, "presence").People; len(people) != 1 {
		t.Fatalf("counted tabs as people %+v", people)
	}
	readFrame(t, second, "ready")
	guest := connect(t, peer, base, path)
	readFrame(t, guest, "access")
	if len(readFrame(t, guest, "presence").People) != 2 || len(readFrame(t, first, "presence").People) != 2 || len(readFrame(t, second, "presence").People) != 2 {
		t.Fatal("missing participant")
	}
	readFrame(t, guest, "ready")
	target := "/api/organizations/" + team.ID + "/members/" + member.MemberID
	owner.PatchJSON(target, payload{"role": "admin"}).AssertNoContent()
	if readFrame(t, guest, "access").Role != "admin" {
		t.Fatal("live role was stale")
	}
	owner.DeleteJSON(target).AssertNoContent()
	closedForPolicy(t, guest)
	if people := readFrame(t, first, "presence").People; len(people) != 1 || people[0]["id"] != team.MemberID {
		t.Fatalf("stale attendance %+v", people)
	}
	if len(readFrame(t, second, "presence").People) != 1 {
		t.Fatal("second tab did not observe removal")
	}
	owner.AssertDatabaseCount("board_connections", 2)
	createTeam(t, owner, "Troy")
	closedForPolicy(t, first)
	closedForPolicy(t, second)
	owner.AssertDatabaseCount("board_connections", 0)
}

func TestWebSocketRejectsAnotherOriginAndClosesOnLogout(t *testing.T) {
	c, base := tests.Server(t)
	signIn(t, c, "Hector")
	createTeam(t, c, "Troy")
	view := createBoard(t, c, "blank")
	path := "/api/boards/" + view.Board.ID + "/live"
	ctx, cancel := context.WithTimeout(t.Context(), 5*time.Second)
	defer cancel()
	conn, res, err := websocket.Dial(ctx, "ws"+strings.TrimPrefix(base, "http")+path, &websocket.DialOptions{HTTPHeader: socketHeaders(t, c, "https://unrelated.example")})
	if conn != nil {
		conn.CloseNow()
	}
	if err == nil || res == nil || res.StatusCode != http.StatusForbidden {
		t.Fatalf("expected cross-origin refusal, got %v", err)
	}
	c.AssertDatabaseCount("board_connections", 0)
	live := connect(t, c, base, path)
	readFrame(t, live, "access")
	readFrame(t, live, "presence")
	readFrame(t, live, "revision")
	c.PostJSON("/api/logout", payload{}).AssertNoContent()
	closedForPolicy(t, live)
	c.AssertDatabaseCount("board_connections", 0)
}

func TestReplayWindowDetectsMissingOrFutureRevisions(t *testing.T) {
	c, base := tests.Server(t)
	signIn(t, c, "Athena")
	createTeam(t, c, "Olympus")
	view := createBoard(t, c, "blank")
	path := "/api/boards/" + view.Board.ID
	for range 101 {
		c.PostJSON(path, payload{"type": "board.rename", "title": "Edited"}).AssertOK()
	}
	c.AssertDatabaseCount("board_events", 100)
	for _, since := range []string{"0", "102"} {
		socket := connect(t, c, base, path+"/live?since="+since)
		readFrame(t, socket, "access")
		readFrame(t, socket, "presence")
		readFrame(t, socket, "refresh")
		socket.CloseNow()
	}
	socket := connect(t, c, base, path+"/live?since=1")
	readFrame(t, socket, "access")
	readFrame(t, socket, "presence")
	for n := int64(2); n <= 101; n++ {
		if rev := readFrame(t, socket, "change").Board.Revision; rev != n {
			t.Fatalf("replay skipped from %d to %d", n-1, rev)
		}
	}
	if readFrame(t, socket, "ready").Revision != 101 {
		t.Fatal("incorrect replay boundary")
	}
}

func TestAgentPresenceFollowsTheGrantWithoutCountingItsOwnerAsOnline(t *testing.T) {
	c, base := tests.Server(t)
	signIn(t, c, "Athena")
	team := createTeam(t, c, "Olympus")
	_, peer := join(t, c, team, "Hector", "member")
	view := createBoard(t, c, "blank")
	other := createBoard(t, c, "blank")
	ctx := c.Context()
	visit := func(board string, expiry int) string {
		t.Helper()
		id := str.ULID()
		if _, err := db.Exec(ctx, "INSERT INTO mcp_clients(id,name,redirect_uri) VALUES(?,'Codex','http://127.0.0.1:9012/callback')", id); err != nil {
			t.Fatal(err)
		}
		if _, err := db.Exec(ctx, `INSERT INTO mcp_grants
            (id,member_id,client,board_id,expires_at,scope,client_id,email,access_until,resource)
            SELECT ?,m.id,'Codex',?,unixepoch()+60,'board:read',?,u.email,unixepoch()+60,?
            FROM memberships m JOIN users u ON u.id=m.user_id WHERE m.id=?`, id, board, id, services.From(ctx).MCPOrigin+"/mcp", peer.MemberID); err != nil {
			t.Fatal(err)
		}
		if _, err := db.Exec(ctx, `INSERT INTO mcp_sessions(id,grant_id,session_hash,action,activity_tool,expires_at,session_until)
            VALUES (?,?,?,'viewing','find_available_work',unixepoch()+?,unixepoch()+3600)`, id, id, id, expiry); err != nil {
			t.Fatal(err)
		}
		return id
	}
	visit(other.Board.ID, 60)
	visit(view.Board.ID, -1)
	first := visit(view.Board.ID, 60)
	socket := connect(t, c, base, "/api/boards/"+view.Board.ID+"/live?since=0")
	readFrame(t, socket, "access")
	snapshot := readFrame(t, socket, "presence")
	if len(snapshot.People) != 1 || snapshot.People[0]["id"] != team.MemberID || len(snapshot.Agents) != 1 {
		t.Fatalf("wrong attendance or board scope %+v", snapshot)
	}
	agent := snapshot.Agents[0]
	if len(agent) != 8 || agent["pending"] != false || agent["tool"] != "find_available_work" || agent["id"] != first || agent["name"] != "Hector" || agent["memberId"] != peer.MemberID || agent["client"] != "Codex" || agent["action"] != "viewing" {
		t.Fatalf("unexpected agent details %+v", agent)
	}
	readFrame(t, socket, "ready")
	visit(view.Board.ID, 2)
	services.From(ctx).Live.Notify(view.Board.ID)
	if len(readFrame(t, socket, "presence").Agents) != 2 {
		t.Fatal("simultaneous grants merged")
	}
	if remaining := readFrame(t, socket, "presence").Agents; len(remaining) != 1 || remaining[0]["id"] != first {
		t.Fatal("short visit did not expire independently")
	}
	if _, err := db.Exec(ctx, "DELETE FROM mcp_grants WHERE id=?", first); err != nil {
		t.Fatal(err)
	}
	services.From(ctx).Live.Notify(view.Board.ID)
	if len(readFrame(t, socket, "presence").Agents) != 0 {
		t.Fatal("revoked agent still visible")
	}
	c.AssertDatabaseCount("board_events", 0)
}
