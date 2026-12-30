package feature_test

import (
	"strings"
	"testing"

	"app/handlers/boards"
	"app/tests"
	"go.laravel.com/db"
	"go.laravel.com/str"
)

func patch(card boards.Card, fields payload) payload {
	return payload{"type": "card.update", "id": card.ID, "version": card.Version, "fields": fields}
}

func TestCardDetailsSurviveMovesAndRejectStaleEdits(t *testing.T) {
	owner := tests.New(t)
	signIn(t, owner, "Athena")
	team := createTeam(t, owner, "Olympus")
	peer, member := join(t, owner, team, "Hera", "member")
	view := createBoard(t, owner, "kanban")
	path := "/api/boards/" + view.Board.ID
	initial := owner.PostJSON(path, payload{
		"type": "card.create", "listId": view.Lists[0].ID, "title": "Launch",
		"assigneeId": strings.ToUpper(member.MemberID), "dueDate": "2028-02-29", "cover": "bloom",
		"labels": []payload{{"name": "  Design  ", "color": "teal"}},
	}).AssertOK().JSON[frame]().Change.Card
	if initial.Version != 1 || initial.AssigneeID == nil || *initial.AssigneeID != member.MemberID || len(initial.Labels.V) != 1 || initial.Labels.V[0].Name != "Design" {
		t.Fatalf("bad creation %+v", initial)
	}
	peer.PostJSON(path, payload{"type": "card.move", "id": initial.ID, "listId": view.Lists[1].ID, "beforeId": nil}).AssertOK()
	item := str.ULID()
	edited := owner.PostJSON(path, patch(initial, payload{
		"description": "First steps\nFinish the docs.",
		"checklist":   []payload{{"id": item, "done": false, "text": "  Proofread  "}},
	})).AssertOK().JSON[frame]().Change.Card
	if edited.ListID != view.Lists[1].ID || edited.Version != 2 || edited.Cover == nil || *edited.Cover != "bloom" || edited.DueDate == nil || *edited.DueDate != "2028-02-29" || len(edited.Checklist.V) != 1 || edited.Checklist.V[0].Text != "Proofread" {
		t.Fatalf("move or fields lost %+v", edited)
	}
	peer.PostJSON(path, patch(initial, payload{"title": "Stale edit"})).AssertStatus(409)
	cleared := peer.PostJSON(path, patch(edited, payload{
		"cover": nil, "dueDate": nil, "assigneeId": nil, "labels": []payload{},
	})).AssertOK().JSON[frame]().Change.Card
	if cleared.AssigneeID != nil || cleared.Cover != nil || cleared.DueDate != nil || len(cleared.Labels.V) > 0 || cleared.Description != edited.Description || cleared.Checklist.V[0].ID != item || cleared.Title != "Launch" {
		t.Fatalf("bad patch %+v", cleared)
	}
	owner.AssertDatabaseCount("board_events", 4).AssertDatabaseHas("cards", db.Values{"id": initial.ID, "version": 3, "assignee_id": nil, "cover": nil})
}

func TestInvalidCardPatchesAreAtomic(t *testing.T) {
	owner := tests.New(t)
	signIn(t, owner, "Athena")
	createTeam(t, owner, "Olympus")
	outsider := owner.NewBrowser()
	signIn(t, outsider, "Hermes")
	other := createTeam(t, outsider, "Another")
	view := createBoard(t, owner, "kanban")
	path := "/api/boards/" + view.Board.ID
	initial := owner.PostJSON(path, payload{"type": "card.create", "listId": view.Lists[0].ID, "title": "Launch"}).AssertOK().JSON[frame]().Change.Card
	id := str.ULID()
	for _, fields := range []payload{
		{}, {"version": 1}, {"title": ""}, {"description": strings.Repeat("a", 8001)}, {"completed": nil},
		{"cover": "unknown"}, {"assigneeId": " padded "}, {"assigneeId": ""}, {"dueDate": "2027-02-29"}, {"dueDate": "2028-2-2"},
		{"labels": nil}, {"labels": []payload{{"name": "Red", "color": "green"}, {"name": " RED ", "color": "blue"}}},
		{"labels": []payload{{"name": "ok", "color": "peach"}}}, {"labels": []payload{{"name": "A", "color": "teal", "id": id}}},
		{"checklist": nil}, {"checklist": []payload{{"id": id, "text": "Missing done"}}},
		{"checklist": []payload{{"id": "not-an-id", "text": "Bad", "done": true}}},
		{"checklist": []payload{{"id": id, "text": "one", "done": true}, {"id": strings.ToUpper(id), "text": "two", "done": false}}},
	} {
		owner.PostJSON(path, patch(initial, fields)).AssertStatus(400)
	}
	// Another team's membership resolves to nobody here, which is a conflict with
	// the roster rather than a malformed request.
	owner.PostJSON(path, payload{"type": "card.create", "listId": initial.ListID, "assigneeId": other.MemberID, "title": "Cross-team"}).AssertStatus(409)
	owner.PostJSON(path, patch(initial, payload{"assigneeId": other.MemberID})).AssertStatus(409)
	owner.AssertDatabaseCount("board_events", 1).AssertDatabaseCount("cards", 1).AssertDatabaseHas("cards", db.Values{"id": initial.ID, "version": 1, "title": "Launch"})
}

func TestCompletionReordersOnlyOnToggle(t *testing.T) {
	client := tests.New(t)
	signIn(t, client, "Hector")
	createTeam(t, client, "Troy")
	view := createBoard(t, client, "kanban")
	path := "/api/boards/" + view.Board.ID
	create := func(name string) boards.Card {
		return client.PostJSON(path, payload{"type": "card.create", "listId": view.Lists[0].ID, "title": name}).AssertOK().JSON[frame]().Change.Card
	}
	one, two := create("one"), create("two")
	toggle := func(card boards.Card, done bool) boards.Card {
		return client.PostJSON(path, patch(card, payload{"completed": done})).AssertOK().JSON[frame]().Change.Card
	}
	done := toggle(one, true)
	if done.Position <= two.Position || !done.Completed {
		t.Fatal("completion did not sink the card")
	}
	create("three")
	again := toggle(done, true)
	if again.Position != done.Position {
		t.Fatal("a repeated save reshuffled the list")
	}
	reopened := toggle(again, false)
	if reopened.Position >= two.Position || reopened.Completed {
		t.Fatal("reopening did not restore the card to the top")
	}
}
