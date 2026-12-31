package feature_test

import (
	"app/handlers/boards"
	"app/tests"
	"strings"
	"testing"

	"go.laravel.com/db"
)

func TestMovesMatchSnapshotsAndEvents(t *testing.T) {
	c := tests.New(t)
	signIn(t, c, "Atlas")
	createTeam(t, c, "Olympus")
	view := createBoard(t, c, "kanban")
	path := "/api/boards/" + view.Board.ID
	first, last := view.Lists[0].ID, view.Lists[3].ID
	c.PostJSON(path, payload{"type": "list.move", "id": strings.ToUpper(last), "beforeId": strings.ToUpper(first)}).AssertOK().AssertJSON(payload{"change": payload{"kind": "list.put", "list": payload{"id": last}}})
	for _, title := range []string{"Draft", "Review"} {
		c.PostJSON(path, payload{"type": "card.create", "listId": first, "title": title}).AssertOK()
	}
	current := c.GetJSON(path).AssertOK().JSON[boards.Snapshot]()
	if current.Lists[0].ID != last || current.Lists[1].ID != first {
		t.Fatal("list move did not persist")
	}
	a, b := current.Cards[0].ID, current.Cards[1].ID
	move := func(id, list string, before any) {
		t.Helper()
		c.PostJSON(path, payload{"type": "card.move", "id": id, "listId": list, "beforeId": before}).AssertOK().AssertJSON(payload{"change": payload{"kind": "card.put", "card": payload{"id": id, "listId": list, "version": 1}}})
	}
	move(b, first, a)
	if c.GetJSON(path).AssertOK().JSON[boards.Snapshot]().Cards[0].ID != b {
		t.Fatal("same-list reorder failed")
	}
	move(a, last, nil)
	move(b, last, a)
	move(b, last, nil)
	final := c.GetJSON(path).AssertOK().JSON[boards.Snapshot]()
	if final.Board.Revision != 7 || len(final.Cards) != 2 || final.Cards[0].ID != a || final.Cards[1].ID != b || final.Cards[0].ListID != last || final.Cards[1].ListID != last {
		t.Fatalf("unexpected move result %+v", final)
	}
	c.AssertDatabaseCount("board_events", 7)
}

func TestInvalidMovesLeaveBoardUnchanged(t *testing.T) {
	c := tests.New(t)
	signIn(t, c, "Atlas")
	createTeam(t, c, "Olympus")
	a, b := createBoard(t, c, "kanban"), createBoard(t, c, "kanban")
	path := "/api/boards/" + a.Board.ID
	list, other := a.Lists[0].ID, b.Lists[0].ID
	c.PostJSON(path, payload{"type": "card.create", "listId": list, "title": "Draft"}).AssertOK()
	card := c.GetJSON(path).AssertOK().JSON[boards.Snapshot]().Cards[0].ID
	for _, bad := range []payload{
		{"type": "list.move", "id": list},
		{"type": "list.move", "id": list, "beforeId": ""},
		{"type": "card.move", "id": card, "beforeId": nil},
		{"type": "card.move", "id": card, "listId": list, "beforeId": false},
		{"type": "board.rename", "title": "Oops", "beforeId": nil},
	} {
		c.PostJSON(path, bad).AssertStatus(400)
	}
	c.PostJSON(path, payload{"type": "list.move", "id": other, "beforeId": nil}).AssertNotFound()
	c.PostJSON(path, payload{"type": "card.move", "id": card, "listId": other, "beforeId": nil}).AssertNotFound()
	c.PostJSON(path, payload{"type": "list.move", "id": list, "beforeId": other}).AssertStatus(409)
	c.PostJSON(path, payload{"type": "card.move", "id": card, "listId": list, "beforeId": card}).AssertStatus(409)
	c.AssertDatabaseCount("board_events", 1).AssertDatabaseHas("boards", db.Values{"id": a.Board.ID, "revision": 1}).AssertDatabaseHas("cards", db.Values{"id": card, "list_id": list})
}
