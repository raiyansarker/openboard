package feature_test

import (
	"testing"

	"app/handlers/boards"
	"app/tests"
	"go.laravel.com/db"
)

func TestBoardAppearanceAndAssignmentsAreScoped(t *testing.T) {
	owner := tests.New(t)
	signIn(t, owner, "Athena")
	outside := createTeam(t, owner, "Other")
	team := createTeam(t, owner, "Olympus")
	c, member := join(t, owner, team, "Hera", "member")
	view := createBoard(t, c, "blank")
	path := "/api/boards/" + view.Board.ID
	for _, bad := range []payload{
		{"type": "board.design"}, {"type": "board.design", "tone": "pink"}, {"type": "board.design", "cover": "other"},
		{"type": "board.design", "pattern": nil}, {"type": "board.assign"}, {"type": "board.assign", "assigneeId": outside.MemberID},
	} {
		c.PostJSON(path, bad).AssertStatus(400)
	}
	c.PostJSON(path, payload{"type": "board.design", "cover": "tide", "tone": "sky"}).AssertOK()
	c.PostJSON(path, payload{"type": "board.design", "pattern": "grid"}).AssertOK()
	c.PostJSON(path, payload{"type": "board.assign", "assigneeId": member.MemberID}).AssertOK()
	owner.GetJSON(path).AssertOK().AssertJSON(payload{"board": payload{
		"cover": "tide", "tone": "sky", "pattern": "grid", "assigneeId": member.MemberID, "revision": 3,
	}})
	c.PostJSON(path, payload{"type": "board.design", "cover": nil}).AssertOK()
	c.PostJSON(path, payload{"type": "board.assign", "assigneeId": nil}).AssertOK()
	owner.AssertDatabaseHas("boards", db.Values{"id": view.Board.ID, "cover": nil, "assignee_id": nil, "pattern": "grid", "tone": "sky"})
}

func TestMembershipRemovalRefreshesAffectedBoardsAndInvalidatesOldEditors(t *testing.T) {
	owner, base := tests.Server(t)
	signIn(t, owner, "Athena")
	team := createTeam(t, owner, "Olympus")
	_, member := join(t, owner, team, "Hector", "member")
	view := createBoard(t, owner, "kanban")
	other := createBoard(t, owner, "blank")
	path := "/api/boards/" + view.Board.ID
	owner.PostJSON(path, payload{"type": "board.assign", "assigneeId": member.MemberID}).AssertOK()
	var last boards.Card
	for range 2 {
		last = owner.PostJSON(path, payload{"type": "card.create", "listId": view.Lists[0].ID, "title": "Draft", "assigneeId": member.MemberID}).AssertOK().JSON[frame]().Change.Card
	}
	socket := connect(t, owner, base, path+"/live?since=3")
	for _, kind := range []string{"access", "presence", "ready"} {
		readFrame(t, socket, kind)
	}
	owner.DeleteJSON("/api/organizations/" + team.ID + "/members/" + member.MemberID).AssertNoContent()
	readFrame(t, socket, "refresh")
	fresh := owner.GetJSON(path).AssertOK().JSON[boards.Snapshot]()
	if fresh.Board.Revision != 4 || fresh.Board.AssigneeID != nil || len(fresh.Cards) != 2 {
		t.Fatalf("incorrect assignment cleanup %+v", fresh)
	}
	for _, card := range fresh.Cards {
		if card.AssigneeID != nil || card.Version != 2 {
			t.Fatalf("stale assignment %+v", card)
		}
	}
	owner.PostJSON(path, patch(last, payload{"description": "Old editor"})).AssertStatus(409)
	owner.AssertDatabaseHas("boards", db.Values{"id": other.Board.ID, "revision": 0})
	_, again := join(t, owner, team, "Hector", "member")
	if again.MemberID == member.MemberID {
		t.Fatal("rejoining reused an old membership")
	}
	owner.PostJSON(path, payload{"type": "board.assign", "assigneeId": member.MemberID}).AssertStatus(400)
}
