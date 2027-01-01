package feature_test

import (
	"app/handlers/boards"
	"app/tests"
	"encoding/json"
	"fmt"
	"go.laravel.com/db"
	"go.laravel.com/laraveltest"
	"slices"
	"strings"
	"testing"
)

// peek is the shape a connecting client reads from tools/list, so a wrong enum
// or a required format is a failure rather than a substring that happens to be
// present somewhere in the response.
type peek struct {
	Result struct {
		Tools []struct {
			Name        string `json:"name"`
			Description string `json:"description"`
			InputSchema struct {
				Properties           map[string]json.RawMessage `json:"properties"`
				Required             []string                   `json:"required"`
				AdditionalProperties bool                       `json:"additionalProperties"`
			} `json:"inputSchema"`
		} `json:"tools"`
	} `json:"result"`
}

func (p peek) comment(t *testing.T) (properties map[string]json.RawMessage, required []string, additional bool, description string) {
	t.Helper()
	for _, tool := range p.Result.Tools {
		if tool.Name == "post_comment" {
			return tool.InputSchema.Properties, tool.InputSchema.Required, tool.InputSchema.AdditionalProperties, tool.Description
		}
	}
	t.Fatal("post_comment is not advertised")
	return nil, nil, false, ""
}

// shape flattens a stored document into readable steps, so the test asserts the
// marks and nodes actually persisted instead of the words in the JSON.
func shape(value any) []string {
	node, ok := value.(map[string]any)
	if !ok {
		return nil
	}
	var steps []string
	if kind, ok := node["type"].(string); ok && kind != "" {
		step := kind
		if text, ok := node["text"].(string); ok {
			step += " " + fmt.Sprintf("%q", text)
		}
		if marks, ok := node["marks"].([]any); ok {
			names := make([]string, 0, len(marks))
			for _, mark := range marks {
				if entry, ok := mark.(map[string]any); ok {
					if name, ok := entry["type"].(string); ok {
						names = append(names, name)
					}
				}
			}
			step += " {" + fmt.Sprint(names) + "}"
		}
		steps = append(steps, step)
	}
	if children, ok := node["content"].([]any); ok {
		for _, child := range children {
			steps = append(steps, shape(child)...)
		}
	}
	return steps
}

func bodies(t *testing.T, client *laraveltest.Client, discussion string) [][]string {
	t.Helper()
	page := client.GetJSON(discussion).AssertOK().JSON[map[string]any]()
	items, ok := page["items"].([]any)
	if !ok {
		t.Fatalf("no items in the discussion: %v", page)
	}
	// The endpoint pages newest first; report in posting order.
	shapes := make([][]string, len(items))
	for i, item := range items {
		comment, ok := item.(map[string]any)
		if !ok {
			t.Fatalf("comment %d is not an object: %v", i, item)
		}
		shapes[len(items)-1-i] = shape(comment["body"])
	}
	return shapes
}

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

	schema := client.PostJSON("/mcp", payload{"id": 1, "jsonrpc": "2.0", "method": "tools/list"}).AssertOK().JSON[peek]()
	properties, required, additional, description := schema.comment(t)
	for _, field := range []string{"id", "revision", "text", "format"} {
		if _, ok := properties[field]; !ok {
			t.Errorf("post_comment does not advertise %q", field)
		}
	}
	if want := []string{"id", "revision", "text"}; !slices.Equal(required, want) {
		t.Errorf("required is %v, want %v: format must stay optional", required, want)
	}
	if additional {
		t.Error("post_comment accepts unknown arguments")
	}
	var format struct {
		Type string   `json:"type"`
		Enum []string `json:"enum"`
	}
	if err := json.Unmarshal(properties["format"], &format); err != nil || format.Type != "string" || !slices.Equal(format.Enum, []string{"plain", "markdown"}) {
		t.Errorf("format is %+v (err %v), want a string enum of plain and markdown", format, err)
	}
	if !strings.Contains(description, "markdown") {
		t.Errorf("the description never mentions markdown: %q", description)
	}
	if !slices.Contains(required, "text") {
		t.Error("text must stay required")
	}

	// Only the formats the tool advertises are accepted.
	for _, value := range []string{"html", "doc", "MARKDOWN", ""} {
		client.PostJSON("/mcp", agentCall("post_comment", payload{"id": card.ID, "revision": 1, "text": "Text", "format": value})).AssertOK().AssertSee("isError")
	}
	// Nor can a tool smuggle attribution or a node through the markdown path.
	for _, extra := range []payload{
		{"author": "Hera"},
		{"memberId": team.MemberID},
		{"body": payload{"type": "mention"}},
		{"marks": []payload{{"type": "bold"}}},
	} {
		args := payload{"id": card.ID, "revision": 1, "text": "Text", "format": "markdown"}
		for key, value := range extra {
			args[key] = value
		}
		client.PostJSON("/mcp", agentCall("post_comment", args)).AssertOK().AssertSee("isError")
	}
	// format belongs to post_comment: the structured tools reject it.
	handoff := payload{"id": card.ID, "revision": 1, "completed": "a", "verification": "b", "risks": "c", "nextOwner": "d", "nextStep": "e", "format": "markdown"}
	client.PostJSON("/mcp", agentCall("post_handoff", handoff)).AssertOK().AssertSee("isError")
	owner.AssertDatabaseCount("comments", 0)

	// Headings, quotes, fenced code and links are not formatting here: they stay
	// text, exactly as they do in the editor's own shortcuts.
	markdown := "**Shipped** the `oauth` fix\n# Heading\nSee [docs](https://example.test)\n- one\n1. first"
	client.PostJSON("/mcp", agentCall("post_comment", payload{"id": card.ID, "revision": 1, "text": markdown, "format": "markdown"})).AssertOK().AssertSee("commentId")
	stored := bodies(t, owner, discussion)
	want := []string{
		"doc",
		"paragraph", `text "Shipped" {[bold]}`, `text " the "`, `text "oauth" {[code]}`, `text " fix"`,
		"paragraph", `text "# Heading"`,
		"paragraph", `text "See [docs](https://example.test)"`,
		"bulletList", "listItem", "paragraph", `text "one"`,
		"orderedList", "listItem", "paragraph", `text "first"`,
	}
	if !slices.Equal(stored[0], want) {
		t.Errorf("stored document\n got: %v\nwant: %v", stored[0], want)
	}

	// The default stays plain text.
	literal := "**Shipped** the fix"
	client.PostJSON("/mcp", agentCall("post_comment", payload{"id": card.ID, "revision": 2, "text": literal})).AssertOK().AssertSee("commentId")
	stored = bodies(t, owner, discussion)
	if want := []string{"doc", "paragraph", `text "**Shipped** the fix"`}; !slices.Equal(stored[1], want) {
		t.Errorf("plain document\n got: %v\nwant: %v", stored[1], want)
	}

	// A mention is still only text: no mention node, no notification.
	client.PostJSON("/mcp", agentCall("post_comment", payload{"id": card.ID, "revision": 3, "text": "**Ping** @Hera", "format": "markdown"})).AssertOK().AssertSee("commentId")
	owner.AssertDatabaseCount("comments", 3)
	owner.AssertDatabaseCount("notifications", 0)
	stored = bodies(t, owner, discussion)
	if want := []string{"doc", "paragraph", `text "Ping" {[bold]}`, `text " @Hera"`}; !slices.Equal(stored[2], want) {
		t.Errorf("mention document\n got: %v\nwant: %v", stored[2], want)
	}
}

func cardNamed(t *testing.T, snapshot boards.Snapshot, title string) boards.Card {
	t.Helper()
	for _, card := range snapshot.Cards {
		if card.Title == title {
			return card
		}
	}
	t.Fatalf("card %q is missing", title)
	return boards.Card{}
}

// A tool sends the same markdown for a card description that it sends for a
// comment, and the board stores the document the editor authors.
func TestMCPMarkdownDescription(t *testing.T) {
	owner := tests.New(t, laraveltest.Env(map[string]string{"MCP_ORIGIN": mcpOrigin}))
	signIn(t, owner, "Athena")
	team := createTeam(t, owner, "Olympus")
	join(t, owner, team, "Hera", "member")
	board := createBoard(t, owner, "kanban")
	path := "/api/boards/" + board.Board.ID
	card := owner.PostJSON(path, payload{"type": "card.create", "listId": board.Lists[0].ID, "title": "Draft"}).AssertOK().JSON[frame]().Change.Card
	a, _ := agentGrant(t, owner, team.MemberID, board.Board.ID)
	client := a.WithHeader("Mcp-Session-Id", agentSession(t, a))
	snapshot := func() boards.Snapshot { return owner.GetJSON(path).AssertOK().JSON[boards.Snapshot]() }

	// The format must be one the tool advertises, and it needs text to convert.
	client.PostJSON("/mcp", agentCall("update_card", payload{"id": card.ID, "version": 1, "description": "Text", "descriptionFormat": "html"})).AssertOK().AssertSee("isError")
	client.PostJSON("/mcp", agentCall("update_card", payload{"id": card.ID, "version": 1, "descriptionFormat": "markdown"})).AssertOK().AssertSee("isError")
	client.PostJSON("/mcp", agentCall("update_card", payload{"id": card.ID, "version": 1, "description": payload{"type": "doc"}, "descriptionFormat": "markdown"})).AssertOK().AssertSee("isError")

	client.PostJSON("/mcp", agentCall("update_card", payload{"id": card.ID, "version": 1, "description": "## Why\n\n- **fast**\n- `lean`", "descriptionFormat": "markdown"})).AssertOK().AssertSee("version")
	saved := cardNamed(t, snapshot(), "Draft")
	if saved.DescriptionDoc == nil {
		t.Fatal("a markdown description did not become a document")
	}
	nodes := saved.DescriptionDoc.V.Content
	if len(nodes) != 3 || nodes[0].Content[0].Text != "## Why" || nodes[2].Type != "bulletList" {
		t.Fatalf("unexpected document %+v", nodes)
	}
	if items := nodes[2].Content; len(items) != 2 ||
		items[0].Content[0].Content[0].Marks[0].Type != "bold" ||
		items[1].Content[0].Content[0].Marks[0].Type != "code" {
		t.Fatalf("lost formatting %+v", nodes[2])
	}

	// Plain text stays the default and still clears the document.
	client.PostJSON("/mcp", agentCall("update_card", payload{"id": card.ID, "version": 2, "description": "**plain**"})).AssertOK()
	saved = cardNamed(t, snapshot(), "Draft")
	if saved.DescriptionDoc != nil || saved.Description != "**plain**" {
		t.Fatalf("a plain description kept a document: %+v", saved.DescriptionDoc)
	}

	// Removing every character removes the description.
	client.PostJSON("/mcp", agentCall("update_card", payload{"id": card.ID, "version": 3, "description": "  ", "descriptionFormat": "markdown"})).AssertOK()
	saved = cardNamed(t, snapshot(), "Draft")
	if saved.DescriptionDoc != nil || saved.Description != "" {
		t.Fatal("an empty markdown description was stored")
	}

	// create_card takes the same format.
	// Creating a card stays plain text: a rich description is set by an update.
	before := len(snapshot().Cards)
	client.PostJSON("/mcp", agentCall("create_card", payload{"listId": board.Lists[0].ID, "title": "Created", "description": "- one", "descriptionFormat": "markdown", "revision": snapshot().Board.Revision})).AssertOK().AssertSee("isError")
	if after := len(snapshot().Cards); after != before {
		t.Fatalf("a rejected create still added a card: %d -> %d", before, after)
	}
}
