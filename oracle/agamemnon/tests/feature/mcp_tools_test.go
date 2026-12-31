package feature_test

import (
	"context"
	"encoding/json"
	"strings"
	"testing"

	"app/handlers/boards"
	"app/tests"
	"go.laravel.com/db"
	"go.laravel.com/routing"
)

func TestMCPBoardTools(t *testing.T) {
	client := tests.New(t)
	signIn(t, client, "Athena")
	team := createTeam(t, client, "Olympus")
	_, peer := join(t, client, team, "Hera", "member")
	view := createBoard(t, client, "kanban")
	sibling := createBoard(t, client, "kanban")
	siblingCard := client.PostJSON("/api/boards/"+sibling.Board.ID, payload{"type": "card.create", "listId": sibling.Lists[0].ID, "title": "Secret"}).AssertOK().JSON[frame]().Change.Card
	outside := client.NewBrowser()
	signIn(t, outside, "Artemis")
	other := createTeam(t, outside, "Separate")
	foreign := createBoard(t, outside, "kanban")
	foreignCard := outside.PostJSON("/api/boards/"+foreign.Board.ID, payload{"type": "card.create", "listId": foreign.Lists[0].ID, "title": "Secret"}).AssertOK().JSON[frame]().Change.Card

	call := func(member, name string, input payload, write, wantOK bool) boards.AgentResult {
		t.Helper()
		args, err := json.Marshal(input)
		if err != nil {
			t.Fatal(err)
		}
		var res boards.AgentResult
		err = db.Transaction(client.Context(), func(ctx context.Context) error {
			var e error
			res, e = boards.RunAgentTool(ctx, member, view.Board.ID, name, args, boards.AgentPermissions{Edit: write})
			return e
		})
		if (err == nil) != wantOK {
			t.Fatalf("%s(%v): expected success=%v, got %v", name, input, wantOK, err)
		}
		return res
	}

	if len(boards.AgentTools(boards.AgentPermissions{})) != 4 || len(boards.AgentTools(boards.AgentPermissions{Edit: true})) != 8 {
		t.Fatal("unexpected tools for grant")
	}
	call(other.MemberID, "read_board", payload{}, false, false)
	call(peer.MemberID, "read_board", payload{"offset": -1}, false, false)
	call(peer.MemberID, "read_card", payload{"id": siblingCard.ID}, false, false)
	call(peer.MemberID, "update_card", payload{"id": siblingCard.ID, "title": "Wrong", "version": 1}, true, false)
	call(peer.MemberID, "create_card", payload{"listId": sibling.Lists[0].ID, "title": "Wrong", "revision": 0}, true, false)
	call(peer.MemberID, "read_card", payload{"id": foreignCard.ID}, false, false)
	call(peer.MemberID, "read_board", payload{"boardId": foreign.Board.ID}, false, false)
	call(peer.MemberID, "create_card", payload{"listId": foreign.Lists[0].ID, "title": "Wrong", "revision": 0}, true, false)
	call(peer.MemberID, "create_card", payload{"listId": view.Lists[0].ID, "title": "Wrong", "revision": 0, "type": "board.delete"}, true, false)
	for _, invalid := range []any{nil, payload{"type": "doc"}, strings.Repeat("a", 8001)} {
		call(peer.MemberID, "create_card", payload{"listId": view.Lists[0].ID, "title": "Invalid", "description": invalid, "revision": 0}, true, false)
	}
	args := payload{"listId": view.Lists[0].ID, "title": "Launch", "description": "First draft", "revision": 0}
	call(peer.MemberID, "create_card", args, false, false)
	created := call(peer.MemberID, "create_card", args, true, true)
	if created.Action != "editing" || !routing.ULID(created.CardID) {
		t.Fatalf("invalid create receipt %+v", created)
	}
	call(peer.MemberID, "create_card", args, true, false)
	id := created.CardID
	client.AssertDatabaseHas("cards", db.Values{"id": id, "description": "First draft", "version": 1})
	call(peer.MemberID, "delete_card", payload{"id": id}, true, false)
	call(peer.MemberID, "update_card", payload{"id": id, "version": 1, "assigneeId": team.MemberID}, true, false)
	call(peer.MemberID, "update_card", payload{"id": id, "version": 1, "checklist": []any{nil}}, true, false)
	edit := payload{"id": id, "version": 1, "description": "Take off", "checklist": []payload{{"text": "Review", "done": false}}}
	call(peer.MemberID, "update_card", edit, true, true)
	call(peer.MemberID, "update_card", edit, true, false)
	claim := call(peer.MemberID, "claim_card", payload{"id": id, "version": 2}, true, true)
	if claim.Action != "coordinating" || claim.CardID != id {
		t.Fatal("missing claim activity")
	}
	call(team.MemberID, "claim_card", payload{"id": id, "version": 3}, true, false)
	call(peer.MemberID, "move_card", payload{"id": id, "listId": view.Lists[1].ID, "revision": 2}, true, false)
	call(peer.MemberID, "move_card", payload{"id": id, "listId": view.Lists[1].ID, "revision": 3}, true, true)

	read := call(peer.MemberID, "read_card", payload{"id": id}, false, true)
	var card boards.Card
	data, err := json.Marshal(read.Value)
	if err != nil || json.Unmarshal(data, &card) != nil {
		t.Fatal("invalid card result")
	}
	if read.Action != "viewing" || read.CardID != id || card.Version != 3 || card.AssigneeID == nil || *card.AssigneeID != peer.MemberID || len(card.Checklist.V) != 1 || !routing.ULID(card.Checklist.V[0].ID) || card.ListID != view.Lists[1].ID {
		t.Fatalf("unexpected saved card %+v", card)
	}
	for query, want := range map[string]int{"": 1, "take OFF": 1, "secret": 0, "%": 0} {
		name, input := "read_board", payload{}
		if query != "" {
			name, input = "search_cards", payload{"query": query}
		}
		page := call(peer.MemberID, name, input, false, true)
		var result boards.Snapshot
		data, err := json.Marshal(page.Value)
		if err != nil || json.Unmarshal(data, &result) != nil || result.Board.Revision != 4 || len(result.Lists) != 4 || len(result.Cards) != want {
			t.Fatalf("query %q got %s (%v)", query, data, err)
		}
	}
	client.AssertDatabaseHas("board_events", db.Values{"board_id": view.Board.ID, "revision": 4})
	client.AssertDatabaseHas("boards", db.Values{"id": foreign.Board.ID, "revision": 1})
	client.AssertDatabaseHas("boards", db.Values{"id": sibling.Board.ID, "revision": 1})
}

func TestMCPAvailableWork(t *testing.T) {
	c := tests.New(t)
	signIn(t, c, "Athena")
	team := createTeam(t, c, "Olympus")
	board := createBoard(t, c, "kanban")
	other := createBoard(t, c, "kanban")
	create := func(b boards.Snapshot, title string) boards.Card {
		return c.PostJSON("/api/boards/"+b.Board.ID, payload{"type": "card.create", "listId": b.Lists[0].ID, "title": title}).AssertOK().JSON[frame]().Change.Card
	}
	create(other, "Private")
	done := create(board, "Complete")
	taken := create(board, "Taken")
	free := create(board, "Open")
	path := "/api/boards/" + board.Board.ID
	c.PostJSON(path, patch(done, payload{"completed": true})).AssertOK()
	c.PostJSON(path, patch(taken, payload{"assigneeId": team.MemberID})).AssertOK()
	read := func(offset int) []boards.Card {
		t.Helper()
		data, _ := json.Marshal(payload{"offset": offset})
		result, err := boards.RunAgentTool(c.Context(), team.MemberID, board.Board.ID, "find_available_work", data, boards.AgentPermissions{})
		if err != nil || result.Action != "viewing" {
			t.Fatalf("discovery failed %v", err)
		}
		var snapshot boards.Snapshot
		raw, err := json.Marshal(result.Value)
		if err != nil || json.Unmarshal(raw, &snapshot) != nil || snapshot.Board.ID != board.Board.ID {
			t.Fatal("invalid discovery result")
		}
		return snapshot.Cards
	}
	if got := read(0); len(got) != 1 || got[0].ID != free.ID || got[0].Version != 1 {
		t.Fatalf("unexpected candidates %+v", got)
	}
	if len(read(1)) != 0 {
		t.Fatal("offset must follow filters")
	}
	claim := func(id string, version int) error {
		data, _ := json.Marshal(payload{"id": id, "version": version})
		return db.Transaction(c.Context(), func(ctx context.Context) error {
			_, err := boards.RunAgentTool(ctx, team.MemberID, board.Board.ID, "claim_card", data, boards.AgentPermissions{Edit: true})
			return err
		})
	}
	if claim(done.ID, 2) == nil || claim(taken.ID, 2) == nil {
		t.Fatal("claimed unavailable work")
	}
	c.AssertDatabaseHas("boards", db.Values{"id": board.Board.ID, "revision": 5})
	if err := claim(free.ID, 1); err != nil {
		t.Fatal(err)
	}
	if len(read(0)) != 0 {
		t.Fatal("claimed card still offered")
	}
}

func TestMCPResultProjectionAndPaging(t *testing.T) {
	owner := tests.New(t)
	signIn(t, owner, "Athena")
	team := createTeam(t, owner, "Olympus")
	view := createBoard(t, owner, "kanban")
	path := "/api/boards/" + view.Board.ID
	a, _ := agentGrant(t, owner, team.MemberID, view.Board.ID)
	session := a.WithHeader("Mcp-Session-Id", agentSession(t, a))
	session.PostJSON("/mcp", payload{"jsonrpc": "2.0", "id": 1, "method": "tools/list"}).
		AssertOK().AssertSee("outputSchema").AssertSee("assigneeIds").AssertDontSee("delete_card")
	var ids []string
	for range 51 {
		card := owner.PostJSON(path, payload{"type": "card.create", "listId": view.Lists[0].ID, "title": "Review"}).AssertOK().JSON[frame]().Change.Card
		ids = append(ids, card.ID)
	}
	type page struct {
		Result struct {
			Data struct {
				Board struct {
					URL string `json:"url"`
				} `json:"board"`
				Cards []struct {
					ID  string `json:"id"`
					URL string `json:"url"`
				} `json:"cards"`
				Next int `json:"nextOffset"`
			} `json:"structuredContent"`
		} `json:"result"`
	}
	first := session.PostJSON("/mcp", agentCall("read_board", payload{})).AssertOK().JSON[page]().Result.Data
	if len(first.Cards) != 50 || first.Next != 50 || first.Board.URL == "" {
		t.Fatalf("invalid first page")
	}
	last := session.PostJSON("/mcp", agentCall("search_cards", payload{"query": "review", "offset": first.Next})).AssertOK().JSON[page]().Result.Data
	if len(last.Cards) != 1 || last.Next != 0 || last.Cards[0].ID != ids[50] || last.Cards[0].URL != first.Board.URL+"?card="+ids[50] {
		t.Fatal("invalid last page or link")
	}
	session.PostJSON("/mcp", agentCall("read_card", payload{"id": ids[50]})).AssertOK().AssertSee(last.Cards[0].URL).AssertDontSee("descriptionDoc").AssertDontSee("photoCover").AssertDontSee("commentsRevision")
	session.PostJSON("/mcp", agentCall("update_card", payload{"id": ids[50], "version": 1, "description": "Ready"})).AssertOK().AssertSee("Ready").AssertDontSee("descriptionDoc")
	session.PostJSON("/mcp", agentCall("update_card", payload{"id": ids[50], "version": 1, "description": "Stale"})).AssertOK().AssertSee("current version (2)")
	owner.AssertDatabaseCount("mcp_changes", 1)
}
