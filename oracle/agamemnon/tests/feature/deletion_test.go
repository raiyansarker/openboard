package feature_test

import (
	"testing"

	"app/handlers/boards"
	"app/tests"
	"go.laravel.com/db"
)

func TestDeletionChecksRoleAndBoardBeforeCascading(t *testing.T) {
	owner := tests.New(t)
	signIn(t, owner, "Athena")
	team := createTeam(t, owner, "Olympus")
	member, _ := join(t, owner, team, "Hermes", "member")
	admin, _ := join(t, owner, team, "Hera", "admin")
	view := createBoard(t, owner, "kanban")
	untouched := createBoard(t, owner, "kanban")
	path := "/api/boards/" + view.Board.ID
	otherPath := "/api/boards/" + untouched.Board.ID
	list := view.Lists[0].ID
	add := func(list string) string {
		ack := owner.PostJSON(path, payload{"type": "card.create", "listId": list, "title": "Draft"}).AssertOK().JSON[frame]()
		return ack.Change.Card.ID
	}
	remove, keep := add(list), add(view.Lists[1].ID)
	add(list)
	delCard := payload{"type": "card.delete", "id": remove}
	delList := payload{"type": "list.delete", "id": list}
	member.PostJSON(path, delList).AssertForbidden()
	member.PostJSON(path, payload{"type": "board.delete"}).AssertForbidden()
	owner.PostJSON(otherPath, delCard).AssertNotFound()
	owner.PostJSON(otherPath, delList).AssertNotFound()
	owner.AssertDatabaseCount("board_events", 3)
	member.PostJSON(path, delCard).AssertOK().AssertJSON(payload{"change": payload{"kind": "card.delete", "id": remove}})
	member.PostJSON(path, delCard).AssertNotFound()
	admin.PostJSON(path, delList).AssertOK().AssertJSON(payload{"change": payload{"kind": "list.delete", "id": list}})
	owner.AssertDatabaseCount("cards", 1).AssertDatabaseHas("cards", db.Values{"id": keep}).AssertDatabaseCount("board_events", 5)
	after := owner.GetJSON(path).AssertOK().JSON[boards.Snapshot]()
	if len(after.Lists) != 3 || len(after.Cards) != 1 || after.Board.Revision != 5 {
		t.Fatalf("bad list cascade %+v", after)
	}
	admin.PostJSON(path, payload{"type": "board.delete"}).AssertOK().AssertJSON(payload{"change": payload{"kind": "board.delete"}})
	owner.GetJSON(path).AssertNotFound()
	owner.GetJSON(otherPath).AssertOK()
	owner.AssertDatabaseCount("boards", 1).AssertDatabaseCount("lists", 4).AssertDatabaseCount("cards", 0).AssertDatabaseCount("board_events", 0)
}

func TestDeletingBoardDisconnectsSubscribers(t *testing.T) {
	c, base := tests.Server(t)
	signIn(t, c, "Hector")
	createTeam(t, c, "Troy")
	view := createBoard(t, c, "blank")
	path := "/api/boards/" + view.Board.ID
	socket := connect(t, c, base, path+"/live?since=0")
	for _, kind := range []string{"access", "presence", "ready"} {
		readFrame(t, socket, kind)
	}
	c.PostJSON(path, payload{"type": "board.delete"}).AssertOK()
	closedForPolicy(t, socket)
	c.AssertDatabaseCount("board_connections", 0)
}
