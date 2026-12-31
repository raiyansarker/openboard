package feature_test

import (
	"app/handlers/boards"
	"app/tests"
	"go.laravel.com/db"
	"go.laravel.com/laraveltest"
	"testing"
)

func TestMCPBlockers(t *testing.T) {
	owner := tests.New(t, laraveltest.Env(map[string]string{"MCP_ORIGIN": mcpOrigin}))
	signIn(t, owner, "Athena")
	team := createTeam(t, owner, "Olympus")
	board := createBoard(t, owner, "kanban")
	path := "/api/boards/" + board.Board.ID
	create := func(b boards.Snapshot, title string) boards.Card {
		return owner.PostJSON("/api/boards/"+b.Board.ID, payload{"type": "card.create", "listId": b.Lists[0].ID, "title": title}).AssertOK().JSON[frame]().Change.Card
	}
	a := create(board, "Publish")
	b := create(board, "Approve")
	c := create(board, "Prepare")
	other := create(createBoard(t, owner, "kanban"), "Private")
	agent, id := agentGrant(t, owner, team.MemberID, board.Board.ID)
	client := agent.WithHeader("Mcp-Session-Id", agentSession(t, agent))
	report := func(card, blocker string, rev int) payload {
		return agentCall("report_blocker", payload{"id": card, "blockerId": blocker, "revision": rev, "reason": "Release sequence", "resolver": "Release lead"})
	}
	client.PostJSON("/mcp", report(a.ID, b.ID, 3)).AssertOK().AssertSee("isError")
	if _, err := db.Exec(owner.Context(), "UPDATE mcp_grants SET can_comment=1 WHERE id=?", id); err != nil {
		t.Fatal(err)
	}
	client.PostJSON("/mcp", report(a.ID, other.ID, 3)).AssertOK().AssertSee("isError").AssertDontSee("Private")
	client.PostJSON("/mcp", report(a.ID, a.ID, 3)).AssertOK().AssertSee("isError")
	client.PostJSON("/mcp", report(a.ID, b.ID, 3)).AssertOK().AssertSee("commentId")
	client.PostJSON("/mcp", report(a.ID, b.ID, 4)).AssertOK().AssertSee("isError")
	client.PostJSON("/mcp", report(b.ID, c.ID, 4)).AssertOK().AssertSee("commentId")
	client.PostJSON("/mcp", report(c.ID, a.ID, 5)).AssertOK().AssertSee("isError")
	owner.AssertDatabaseCount("comments", 2)
	owner.AssertDatabaseHas("boards", db.Values{"id": board.Board.ID, "revision": 5})
	owner.GetJSON(path + "/cards/" + a.ID + "/comments").AssertOK().AssertSee(b.ID).AssertSee("Release lead")
	available := agentCall("find_available_work", payload{})
	client.PostJSON("/mcp", available).AssertOK().AssertSee(c.ID).AssertDontSee(a.ID).AssertDontSee(b.ID)
	client.PostJSON("/mcp", agentCall("claim_card", payload{"id": a.ID, "version": 1})).AssertOK().AssertSee("isError")
	saved := owner.PostJSON(path, patch(c, payload{"completed": true})).AssertOK().JSON[frame]().Change.Card
	client.PostJSON("/mcp", available).AssertOK().AssertSee(b.ID).AssertDontSee(a.ID)
	owner.PostJSON(path, patch(saved, payload{"completed": false})).AssertOK()
	client.PostJSON("/mcp", available).AssertOK().AssertDontSee(b.ID)
	comment, err := db.SelectOne[string](owner.Context(), "SELECT id FROM comments WHERE card_id=?", a.ID)
	if err != nil {
		t.Fatal(err)
	}
	owner.PostJSON(path, payload{"type": "comment.delete", "id": comment, "cardId": a.ID}).AssertOK()
	client.PostJSON("/mcp", available).AssertOK().AssertSee(a.ID)
	owner.PostJSON(path, payload{"type": "card.delete", "id": c.ID}).AssertOK()
	client.PostJSON("/mcp", available).AssertOK().AssertSee(b.ID)
	owner.AssertDatabaseCount("comments", 1)
}
