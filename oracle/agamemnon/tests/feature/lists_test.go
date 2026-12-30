package feature_test

import (
	"testing"

	"app/handlers/boards"
	"app/tests"
	"go.laravel.com/db"
)

func TestMembersCanEditListDetailsWithoutMovingCards(t *testing.T) {
	owner := tests.New(t)
	signIn(t, owner, "Athena")
	team := createTeam(t, owner, "Olympus")
	member, _ := join(t, owner, team, "Hera", "member")
	view := createBoard(t, owner, "kanban")
	path := "/api/boards/" + view.Board.ID
	first := view.Lists[0]
	member.PostJSON(path, payload{"type": "card.create", "listId": first.ID, "title": "Draft"}).AssertOK()
	member.PostJSON(path, payload{"type": "list.update", "id": first.ID, "title": "  Plan  ", "color": "mint"}).
		AssertOK().AssertJSON(payload{"change": payload{"kind": "list.put", "list": payload{"title": "Plan", "icon": first.Icon, "color": "mint"}}})
	owner.PostJSON(path, payload{"type": "list.update", "id": first.ID, "icon": "inbox"}).AssertOK()
	for _, bad := range []payload{
		{}, {"title": " "}, {"icon": "unknown"}, {"color": ""}, {"title": nil}, {"icon": "check", "unexpected": nil},
	} {
		bad["type"] = "list.update"
		bad["id"] = first.ID
		member.PostJSON(path, bad).AssertStatus(400)
	}
	other := createBoard(t, owner, "kanban")
	member.PostJSON(path, payload{"type": "list.update", "id": other.Lists[0].ID, "icon": "check"}).AssertNotFound()
	current := owner.GetJSON(path).AssertOK().JSON[boards.Snapshot]()
	if len(current.Cards) != 1 || current.Cards[0].ListID != first.ID || current.Board.Revision != 3 {
		t.Fatalf("wrong snapshot %+v", current)
	}
	owner.AssertDatabaseHas("lists", db.Values{"id": first.ID, "title": "Plan", "color": "mint", "icon": "inbox", "position": first.Position})
	owner.AssertDatabaseCount("board_events", 3)
}
