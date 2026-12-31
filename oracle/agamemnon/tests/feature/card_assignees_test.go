package feature_test

import (
	"slices"
	"testing"

	"app/handlers/boards"
	"app/tests"
)

func TestMultipleCardAssignees(t *testing.T) {
	owner := tests.New(t)
	signIn(t, owner, "Athena")
	other := createTeam(t, owner, "Other")
	team := createTeam(t, owner, "Olympus")
	peer, member := join(t, owner, team, "Hera", "member")
	view := createBoard(t, owner, "kanban")
	path := "/api/boards/" + view.Board.ID
	ids := []string{team.MemberID, member.MemberID}
	card := owner.PostJSON(path, payload{"type": "card.create", "listId": view.Lists[0].ID, "title": "Joint review", "assigneeIds": ids}).AssertOK().JSON[frame]().Change.Card
	if !slices.Equal(card.AssigneeIDs.V, ids) || card.AssigneeID == nil || *card.AssigneeID != team.MemberID {
		t.Fatal("missing assignments")
	}
	roster := owner.GetJSON("/api/organizations/" + team.ID + "/members").AssertOK().JSON[[]struct {
		OpenCards int `json:"openCards"`
	}]()
	if len(roster) != 2 || roster[0].OpenCards != 1 || roster[1].OpenCards != 1 {
		t.Fatal("both people should have one open card")
	}
	work := "/api/work?organizationId=" + team.ID
	if len(owner.GetJSON(work).AssertOK().JSON[boards.Work]().Cards) != 1 || len(peer.GetJSON(work).AssertOK().JSON[boards.Work]().Cards) != 1 {
		t.Fatal("both people should see the card")
	}
	patch := func(version int, fields payload) payload {
		return payload{"type": "card.update", "id": card.ID, "version": version, "fields": fields}
	}
	for _, bad := range []payload{{"assigneeIds": nil}, {"assigneeIds": []string{team.MemberID, team.MemberID}}, {"assigneeIds": ids, "assigneeId": nil}} {
		owner.PostJSON(path, patch(1, bad)).AssertStatus(400)
	}
	owner.PostJSON(path, patch(1, payload{"assigneeIds": []string{member.MemberID, other.MemberID}})).AssertStatus(409)
	owner.PostJSON(path, patch(1, payload{"assigneeId": nil})).AssertStatus(409)
	saved := owner.PostJSON(path, patch(1, payload{"title": "Keep both"})).AssertOK().JSON[frame]().Change.Card
	if !slices.Equal(saved.AssigneeIDs.V, ids) {
		t.Fatal("unrelated change lost assignments")
	}
	owner.PostJSON(path, patch(2, payload{"assigneeIds": ids[1:]})).AssertOK()
	if len(owner.GetJSON(work).AssertOK().JSON[boards.Work]().Cards) != 0 || len(peer.GetJSON(work).AssertOK().JSON[boards.Work]().Cards) != 1 {
		t.Fatal("wrong person removed")
	}
	cleared := owner.PostJSON(path, patch(3, payload{"assigneeIds": []string{}})).AssertOK().JSON[frame]().Change.Card
	if len(cleared.AssigneeIDs.V) != 0 || cleared.AssigneeID != nil {
		t.Fatal("assignment not cleared")
	}
}

func TestSecondaryCardAssigneeDeparture(t *testing.T) {
	owner := tests.New(t)
	signIn(t, owner, "Athena")
	team := createTeam(t, owner, "Olympus")
	_, member := join(t, owner, team, "Hera", "member")
	view := createBoard(t, owner, "kanban")
	path := "/api/boards/" + view.Board.ID
	ids := []string{team.MemberID, member.MemberID}
	card := owner.PostJSON(path, payload{"type": "card.create", "listId": view.Lists[0].ID, "title": "Together", "assigneeIds": ids}).AssertOK().JSON[frame]().Change.Card
	owner.AssertDatabaseCount("notifications", 1)
	owner.PostJSON(path, payload{"type": "card.update", "id": card.ID, "version": 1, "fields": payload{"assigneeIds": ids}}).AssertOK()
	owner.AssertDatabaseCount("notifications", 1)
	owner.DeleteJSON("/api/organizations/" + team.ID + "/members/" + member.MemberID).AssertNoContent()
	after := owner.GetJSON(path).AssertOK().JSON[boards.Snapshot]()
	if after.Board.Revision != 3 || !slices.Equal(after.Cards[0].AssigneeIDs.V, ids) {
		t.Fatal("missing refresh or lost assignment after departure")
	}
	owner.PostJSON(path, payload{"type": "card.update", "id": card.ID, "version": 2, "fields": payload{"assigneeIds": ids, "title": "Still editable"}}).AssertOK()
}
