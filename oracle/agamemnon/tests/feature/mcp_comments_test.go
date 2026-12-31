package feature_test

import (
	"app/tests"
	"go.laravel.com/db"
	"go.laravel.com/laraveltest"
	"testing"
)

func TestMCPCommentConsentAndAttribution(t *testing.T) {
	owner := tests.New(t, laraveltest.Env(map[string]string{"MCP_ORIGIN": mcpOrigin}))
	signIn(t, owner, "Athena")
	team := createTeam(t, owner, "Olympus")
	peer, _ := join(t, owner, team, "Hera", "member")
	board := createBoard(t, owner, "kanban")
	path := "/api/boards/" + board.Board.ID
	card := owner.PostJSON(path, payload{"type": "card.create", "listId": board.Lists[0].ID, "title": "Review"}).AssertOK().JSON[frame]().Change.Card
	comments := "/cards/" + card.ID + "/comments"
	list := payload{"id": 1, "jsonrpc": "2.0", "method": "tools/list"}
	text := agentCall("post_comment", payload{"id": card.ID, "revision": 1, "text": "Review ready\n@Hera"})
	edit, _ := agentGrant(t, owner, team.MemberID, board.Board.ID)
	editor := edit.WithHeader("Mcp-Session-Id", agentSession(t, edit))
	editor.PostJSON("/mcp", list).AssertOK().AssertDontSee("post_comment").AssertDontSee("post_handoff")
	editor.PostJSON("/mcp", text).AssertOK().AssertSee("isError")
	a, id := agentGrant(t, owner, team.MemberID, board.Board.ID)
	if _, err := db.Exec(owner.Context(), "UPDATE mcp_grants SET scope='board:read', can_comment=1 WHERE id=?", id); err != nil {
		t.Fatal(err)
	}
	client := a.WithHeader("Mcp-Session-Id", agentSession(t, a))
	client.PostJSON("/mcp", list).AssertOK().AssertSee("post_comment").AssertSee("post_handoff").AssertDontSee("update_card")
	client.PostJSON("/mcp", agentCall("claim_card", payload{"id": card.ID, "version": 1})).AssertOK().AssertSee("isError")
	for _, fields := range []payload{
		{"id": card.ID, "revision": 1, "text": "   "},
		{"id": card.ID, "revision": 1, "text": "Impersonation", "author": "Hera"},
		{"id": card.ID, "revision": 1, "text": "Mention", "memberId": team.MemberID},
		{"id": card.ID, "revision": 1, "text": payload{"type": "mention"}},
	} {
		client.PostJSON("/mcp", agentCall("post_comment", fields)).AssertOK().AssertSee("isError")
	}
	owner.AssertDatabaseCount("comments", 0)
	client.PostJSON("/mcp", text).AssertOK().AssertSee("commentId")
	client.PostJSON("/mcp", text).AssertOK().AssertSee("isError")
	fields := payload{"id": card.ID, "revision": 2, "completed": "Tested the change", "verification": "All passed", "risks": "No migration", "nextOwner": "Hera"}
	client.PostJSON("/mcp", agentCall("post_handoff", fields)).AssertOK().AssertSee("isError")
	fields["nextStep"] = "Review the patch"
	handoff := agentCall("post_handoff", fields)
	client.PostJSON("/mcp", handoff).AssertOK().AssertSee("commentId")
	client.PostJSON("/mcp", handoff).AssertOK().AssertSee("isError")
	owner.AssertDatabaseCount("comments", 2)
	owner.AssertDatabaseCount("mcp_changes", 2)
	owner.AssertDatabaseCount("notifications", 0)
	owner.AssertDatabaseHas("cards", db.Values{"id": card.ID, "comment_count": 2, "version": 1, "assignee_id": nil})
	owner.DeleteJSON("/api/agents/" + id).AssertNoContent()
	client.PostJSON("/mcp", text).AssertStatus(401)
	peer.GetJSON(path + comments).AssertOK().AssertSee("Athena").AssertSee("Local").AssertSee("Review the patch").AssertSee("Review ready")
	owner.PostJSON(path, payload{"type": "board.publish", "enabled": true}).AssertOK()
	owner.NewBrowser().GetJSON("/api/public/" + publicationKey(t, owner, path) + comments).AssertOK().AssertSee("Athena (via AI)").AssertDontSee("Local").AssertDontSee(team.MemberID)
}
