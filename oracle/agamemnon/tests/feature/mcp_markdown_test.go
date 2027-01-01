package feature_test

import (
	"app/tests"
	"go.laravel.com/db"
	"go.laravel.com/laraveltest"
	"testing"
)

// A tool asks for markdown and the board stores the document the editor would
// have authored, read back through the ordinary API. The same text without the
// format stays literal, so an existing grant keeps its rendering.
func TestMCPMarkdownComment(t *testing.T) {
	owner := tests.New(t, laraveltest.Env(map[string]string{"MCP_ORIGIN": mcpOrigin}))
	signIn(t, owner, "Athena")
	team := createTeam(t, owner, "Olympus")
	join(t, owner, team, "Hera", "member")
	board := createBoard(t, owner, "kanban")
	path := "/api/boards/" + board.Board.ID
	card := owner.PostJSON(path, payload{"type": "card.create", "listId": board.Lists[0].ID, "title": "Review"}).AssertOK().JSON[frame]().Change.Card
	discussion := path + "/cards/" + card.ID + "/comments"
	a, id := agentGrant(t, owner, team.MemberID, board.Board.ID)
	if _, err := db.Exec(owner.Context(), "UPDATE mcp_grants SET scope='board:read', can_comment=1 WHERE id=?", id); err != nil {
		t.Fatal(err)
	}
	client := a.WithHeader("Mcp-Session-Id", agentSession(t, a))

	// The schema advertises the field, so a client can discover it.
	client.PostJSON("/mcp", payload{"id": 1, "jsonrpc": "2.0", "method": "tools/list"}).AssertOK().
		AssertSee(`"format"`).AssertSee("markdown")

	// Only the formats the tool advertises are accepted.
	for _, format := range []string{"html", "doc", "MARKDOWN", ""} {
		client.PostJSON("/mcp", agentCall("post_comment", payload{"id": card.ID, "revision": 1, "text": "Text", "format": format})).AssertOK().AssertSee("isError")
	}
	owner.AssertDatabaseCount("comments", 0)

	// Headings, quotes, fenced code and links are not formatting here: they stay
	// text, exactly as they do in the editor's own shortcuts.
	markdown := "**Shipped** the `oauth` fix ~~today~~\n# Heading\n> quote\nSee [docs](https://example.test)\n- one\n- two\n1. first\n2. second"
	client.PostJSON("/mcp", agentCall("post_comment", payload{"id": card.ID, "revision": 1, "text": markdown, "format": "markdown"})).AssertOK().AssertSee("commentId")
	owner.GetJSON(discussion).AssertOK().
		AssertSee(`"bold"`).
		AssertSee(`"code"`).
		AssertSee(`"strike"`).
		AssertSee("bulletList").
		AssertSee("orderedList").
		AssertDontSee("**Shipped**").
		// A link has no node to become: the syntax survives as text.
		AssertSee("[docs](https://example.test)")

	// The default stays plain text.
	literal := "**Shipped** the fix"
	client.PostJSON("/mcp", agentCall("post_comment", payload{"id": card.ID, "revision": 2, "text": literal})).AssertOK().AssertSee("commentId")
	owner.GetJSON(discussion).AssertOK().AssertSee(literal).AssertSee(`"type":"text","text":"**Shipped** the fix"`)

	// A mention is still only text: no mention node, no notification.
	client.PostJSON("/mcp", agentCall("post_comment", payload{"id": card.ID, "revision": 3, "text": "**Ping** @Hera", "format": "markdown"})).AssertOK().AssertSee("commentId")
	owner.AssertDatabaseCount("comments", 3)
	owner.AssertDatabaseCount("notifications", 0)
	owner.GetJSON(discussion).AssertOK().AssertDontSee(`"mention"`)
}
