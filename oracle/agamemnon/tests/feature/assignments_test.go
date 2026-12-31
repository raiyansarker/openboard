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
		{"type": "board.design", "pattern": nil}, {"type": "board.assign"}, {"type": "board.assign", "assigneeId": " padded "},
	} {
		c.PostJSON(path, bad).AssertStatus(400)
	}
	// A membership of another team is well formed, so it conflicts with this
	// roster instead of reading as a malformed request.
	c.PostJSON(path, payload{"type": "board.assign", "assigneeId": outside.MemberID}).AssertStatus(409)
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
	// The board still names the person who left, and every card they held keeps
	// its id: the work is reviewed and reassigned rather than silently dropped.
	if fresh.Board.Revision != 4 || fresh.Board.AssigneeID == nil || *fresh.Board.AssigneeID != member.MemberID || len(fresh.Cards) != 2 {
		t.Fatalf("a departure should keep the assignments it left behind %+v", fresh)
	}
	for _, card := range fresh.Cards {
		if card.AssigneeID == nil || *card.AssigneeID != member.MemberID || card.Version != 1 {
			t.Fatalf("card should keep its former assignee %+v", card)
		}
	}
	// The assignment did not change the card, so an editor holding version 1 is
	// not stale and the board stays editable after the departure.
	owner.PostJSON(path, patch(last, payload{"description": "Old editor"})).AssertOK()
	owner.AssertDatabaseHas("boards", db.Values{"id": other.Board.ID, "revision": 0})
	_, again := join(t, owner, team, "Hector", "member")
	if again.MemberID == member.MemberID {
		t.Fatal("rejoining reused an old membership")
	}
	owner.PostJSON(path, payload{"type": "board.assign", "assigneeId": member.MemberID}).AssertStatus(409)
}

func TestMyWorkAndTeamAssignmentsUseTheSelectedOrganization(t *testing.T) {
	c := tests.New(t)
	signIn(t, c, "Athena")
	elsewhere := createTeam(t, c, "Other")
	team := createTeam(t, c, "Olympus")
	peer, member := join(t, c, team, "Hector", "member")
	view := createBoard(t, c, "kanban")
	path := "/api/boards/" + view.Board.ID
	c.PostJSON(path, payload{"type": "board.assign", "assigneeId": member.MemberID}).AssertOK()
	add := func(title string, due any) boards.Card {
		return c.PostJSON(path, payload{"type": "card.create", "listId": view.Lists[1].ID, "title": title, "assigneeId": member.MemberID, "dueDate": due}).AssertOK().JSON[frame]().Change.Card
	}
	done := add("Done", "2027-01-01")
	c.PostJSON(path, patch(done, payload{"completed": true})).AssertOK()
	undated := add("No due date", nil)
	next := add("Next", "2027-01-04")
	addCard(t, c, view, "Unassigned")
	work := peer.GetJSON("/api/work?organizationId=" + team.ID).AssertOK().JSON[boards.Work]()
	if work.MemberID != member.MemberID || work.OrganizationID != team.ID || len(work.Boards) != 1 || work.Boards[0].ID != view.Board.ID ||
		len(work.Cards) != 3 || work.Cards[0].ID != next.ID || work.Cards[1].ID != undated.ID || work.Cards[2].ID != done.ID || work.Cards[2].Version != 2 {
		t.Fatalf("wrong work projection %+v", work)
	}
	c.GetJSON("/api/work").AssertOK().AssertJSON(payload{"cards": []any{}, "boards": []any{}})
	c.GetJSON("/api/work?memberId=" + member.MemberID).AssertStatus(400)
	members := "/api/organizations/" + team.ID + "/members"
	open := members + "/" + member.MemberID + "/work"
	assignments := c.GetJSON(open).AssertOK().JSON[[]boards.AssignedCard]()
	if len(assignments) != 2 || assignments[0].List != view.Lists[1].Title || assignments[1].BoardID != view.Board.ID {
		t.Fatalf("wrong open work %+v", assignments)
	}
	roster := c.GetJSON(members).AssertOK().JSON[[]struct {
		OpenCards int `json:"openCards"`
	}]()
	if len(roster) != 2 || roster[0].OpenCards != 0 || roster[1].OpenCards != 2 {
		t.Fatalf("wrong assignment counts %+v", roster)
	}
	c.GetJSON(members + "/" + elsewhere.MemberID + "/work").AssertNotFound()
	c.PostJSON("/api/organizations/"+elsewhere.ID+"/activate", payload{}).AssertNoContent()
	c.GetJSON(open).AssertNotFound()
	c.GetJSON("/api/work?organizationId=" + team.ID).AssertStatus(409)
	c.GetJSON("/api/work").AssertOK().AssertJSON(payload{"cards": []any{}, "boards": []any{}})
}

func TestBoardRosterIsScopedAndOmitsContacts(t *testing.T) {
	owner := tests.New(t)
	signIn(t, owner, "Athena")
	team := createTeam(t, owner, "Olympus")
	peer, me := join(t, owner, team, "Hector", "member")
	path := "/api/boards/" + createBoard(t, owner, "kanban").Board.ID + "/people"
	people := peer.GetJSON(path).AssertOK().JSON[[]map[string]string]()
	if len(people) != 2 || len(people[0]) != 2 || people[0]["id"] != me.MemberID || people[0]["name"] != "Hector" || people[1]["id"] != team.MemberID {
		t.Fatalf("unexpected roster %+v", people)
	}
	createTeam(t, peer, "Troy")
	peer.GetJSON(path).AssertNotFound()
}
