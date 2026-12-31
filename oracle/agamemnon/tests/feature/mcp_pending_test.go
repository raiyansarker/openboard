package feature_test

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"app/tests"
	"github.com/coder/websocket"
	laravel "go.laravel.com"
	"go.laravel.com/db"
	"go.laravel.com/laraveltest"
)

// Pause at the real commit boundary between publishing the target and trying
// to save. No sleeps, production test hooks or shared uncommitted fixture.
func afterPendingWrite(interrupt func(context.Context)) laraveltest.Option {
	return laraveltest.OptionFunc(func(_ testing.TB, opts *laravel.Options) {
		var pending atomic.Bool
		opts.QueryListener = func(ctx context.Context, q db.ExecutedQuery) {
			if strings.Contains(q.SQL, "INSERT INTO mcp_pending") {
				pending.Store(true)
			} else if strings.EqualFold(q.SQL, "commit") && pending.Swap(false) {
				interrupt(ctx)
			}
		}
	})
}

func TestMCPInterruptedWrite(t *testing.T) {
	for _, cause := range []string{"disconnect", "removed", "role", "access expired", "session closed", "cancelled", "human edit"} {
		t.Run(cause, func(t *testing.T) {
			var interrupt func()
			owner, _ := tests.Server(t, laraveltest.Env(map[string]string{"MCP_ORIGIN": mcpOrigin}), afterPendingWrite(func(context.Context) { interrupt() }))
			signIn(t, owner, "Athena")
			team := createTeam(t, owner, "Olympus")
			browser, peer := join(t, owner, team, "Hera", "member")
			board := createBoard(t, owner, "kanban")
			path := "/api/boards/" + board.Board.ID
			card := owner.PostJSON(path, payload{"type": "card.create", "listId": board.Lists[0].ID, "title": "Original"}).AssertOK().JSON[frame]().Change.Card
			a, grant := agentGrant(t, owner, peer.MemberID, board.Board.ID)
			session := a.WithHeader("Mcp-Session-Id", agentSession(t, a))
			other := a.WithHeader("Mcp-Session-Id", agentSession(t, a))
			member := "/api/organizations/" + team.ID + "/members/" + peer.MemberID
			called := false
			interrupt = func() {
				called = true
				owner.AssertDatabaseHas("mcp_pending", db.Values{"tool": "update_card", "card_id": card.ID})
				switch cause {
				case "disconnect":
					browser.DeleteJSON("/api/agents/" + grant).AssertNoContent()
				case "removed":
					owner.DeleteJSON(member).AssertNoContent()
				case "role":
					owner.PatchJSON(member, payload{"role": "admin"}).AssertNoContent()
				case "access expired":
					if _, err := db.Exec(owner.Context(), "UPDATE mcp_grants SET access_until=unixepoch()-1 WHERE id=?", grant); err != nil {
						t.Fatal(err)
					}
				case "session closed":
					session.DeleteJSON("/mcp").AssertNoContent()
				case "cancelled":
					cancel := payload{"jsonrpc": "2.0", "method": "notifications/cancelled", "params": payload{"requestId": "board-test"}}
					other.PostJSON("/mcp", cancel).AssertStatus(202)
					owner.AssertDatabaseCount("mcp_pending", 1)
					session.PostJSON("/mcp", cancel).AssertStatus(202)
				case "human edit":
					owner.PostJSON(path, patch(card, payload{"title": "Human"})).AssertOK()
				}
			}
			result := session.PostJSON("/mcp", agentCall("update_card", payload{"id": card.ID, "version": 1, "title": "Agent"}))
			if !called {
				t.Fatal("write never reached pending state")
			}
			title, revision := "Original", 1
			switch cause {
			case "human edit":
				result.AssertOK().AssertSee("isError")
				title, revision = "Human", 2
			case "cancelled":
				result.AssertOK().AssertSee("cancelled")
			case "session closed":
				result.AssertStatus(404)
			default:
				result.AssertStatus(401)
			}
			owner.AssertDatabaseCount("mcp_pending", 0)
			owner.AssertDatabaseCount("mcp_changes", 0)
			owner.AssertDatabaseCount("board_events", revision)
			owner.AssertDatabaseHas("cards", db.Values{"id": card.ID, "title": title, "version": revision})
			owner.AssertDatabaseMissing("mcp_sessions", db.Values{"action": "editing"})
		})
	}
}

func TestMCPPendingPresenceOnReconnect(t *testing.T) {
	for _, cancel := range []bool{false, true} {
		t.Run(map[bool]string{false: "saved", true: "cancelled"}[cancel], func(t *testing.T) {
			var inspect func()
			owner, base := tests.Server(t, laraveltest.Env(map[string]string{"MCP_ORIGIN": mcpOrigin}), afterPendingWrite(func(context.Context) { inspect() }))
			signIn(t, owner, "Athena")
			team := createTeam(t, owner, "Olympus")
			peer, _ := join(t, owner, team, "Hera", "member")
			board := createBoard(t, owner, "kanban")
			path := "/api/boards/" + board.Board.ID
			card := owner.PostJSON(path, payload{"type": "card.create", "listId": board.Lists[0].ID, "title": "Original"}).AssertOK().JSON[frame]().Change.Card
			a, _ := agentGrant(t, owner, team.MemberID, board.Board.ID)
			session := a.WithHeader("Mcp-Session-Id", agentSession(t, a))
			var socket *websocket.Conn
			inspect = func() {
				socket = connect(t, peer, base, path+"/live?since=1")
				readFrame(t, socket, "access")
				snapshot := readFrame(t, socket, "presence")
				if len(snapshot.People) != 1 || len(snapshot.Agents) != 1 {
					t.Fatalf("unexpected presence %+v", snapshot)
				}
				agent := snapshot.Agents[0]
				if len(agent) != 8 || agent["pending"] != true || agent["tool"] != "update_card" || agent["cardId"] != card.ID || agent["memberId"] != team.MemberID {
					t.Fatalf("invalid pending details %+v", agent)
				}
				readFrame(t, socket, "ready")
				if cancel {
					session.PostJSON("/mcp", payload{"jsonrpc": "2.0", "method": "notifications/cancelled", "params": payload{"requestId": "board-test"}}).AssertStatus(202)
				}
			}
			session.PostJSON("/mcp", agentCall("update_card", payload{"id": card.ID, "version": 1, "title": "Saved"})).AssertOK()
			if socket == nil {
				t.Fatal("write did not start")
			}
			finished := readFrame(t, socket, "presence")
			if cancel {
				if len(finished.Agents) != 0 {
					t.Fatalf("cancelled edit remained visible %+v", finished)
				}
				owner.AssertDatabaseCount("mcp_changes", 0)
			} else {
				if len(finished.Agents) != 1 || finished.Agents[0]["pending"] != false || finished.Agents[0]["tool"] != "update_card" {
					t.Fatalf("missing saved state %+v", finished)
				}
				if change := readFrame(t, socket, "change"); change.Change.Card.Title != "Saved" {
					t.Fatal("wrong saved change")
				}
			}
		})
	}
}

// Exercise a real transport interruption without sending an MCP cancellation.
// Closing the client connection must not cancel the server's cleanup query.
func TestMCPLostHTTPConnection(t *testing.T) {
	clientCtx, cancel := context.WithTimeout(t.Context(), 8*time.Second)
	defer cancel()
	observed := make(chan error, 1)
	c, base := tests.Server(t, laraveltest.Env(map[string]string{"MCP_ORIGIN": mcpOrigin}), afterPendingWrite(func(ctx context.Context) {
		cancel()
		select {
		case <-ctx.Done():
			observed <- ctx.Err()
		case <-time.After(3 * time.Second):
			observed <- errors.New("server did not see the closed connection")
		}
	}))
	signIn(t, c, "Athena")
	team := createTeam(t, c, "Olympus")
	board := createBoard(t, c, "kanban")
	token, _ := agentCredentials(t, c, team.MemberID, board.Board.ID)
	agent := c.NewBrowser().WithToken(token)
	session := agentSession(t, agent)
	data, err := json.Marshal(agentCall("create_card", payload{"title": "Interrupted", "listId": board.Lists[0].ID, "revision": 0}))
	if err != nil {
		t.Fatal(err)
	}
	req, err := http.NewRequestWithContext(clientCtx, http.MethodPost, base+"/mcp", bytes.NewReader(data))
	if err != nil {
		t.Fatal(err)
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Authorization", "Bearer "+token)
	req.Header.Set("Mcp-Session-Id", session)
	res, err := http.DefaultClient.Do(req)
	if res != nil {
		res.Body.Close()
	}
	if !errors.Is(err, context.Canceled) {
		t.Fatalf("expected lost connection, got %v, %v", res, err)
	}
	if err := <-observed; !errors.Is(err, context.Canceled) {
		t.Fatal(err)
	}
	timeout := time.After(3 * time.Second)
	for {
		count, err := db.SelectOne[int](c.Context(), "SELECT count(*) FROM mcp_pending")
		if err != nil {
			t.Fatal(err)
		}
		if count == 0 {
			break
		}
		select {
		case <-timeout:
			t.Fatal("pending presence survived HTTP disconnect")
		case <-time.After(10 * time.Millisecond):
		}
	}
	c.AssertDatabaseCount("cards", 0)
	c.AssertDatabaseCount("board_events", 0)
	c.AssertDatabaseCount("mcp_changes", 0)
	c.AssertDatabaseMissing("mcp_sessions", db.Values{"action": "editing"})
	agent.WithHeader("Mcp-Session-Id", session).PostJSON("/mcp", agentCall("read_board", payload{})).AssertOK().AssertDontSee("Interrupted")
}
