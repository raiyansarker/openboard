package feature_test

import (
	"testing"

	"app/handlers/boards"
	"app/tests"
)

func TestDemotionUpdatesOpenBoardsAndRejectsPreviouslyOfferedActions(t *testing.T) {
	owner, base := tests.Server(t)
	signIn(t, owner, "Athena")
	team := createTeam(t, owner, "Olympus")
	admin, member := join(t, owner, team, "Hector", "admin")
	view := createBoard(t, owner, "kanban")
	path := "/api/boards/" + view.Board.ID
	snapshot := admin.GetJSON(path).AssertOK().JSON[boards.Snapshot]()
	if !view.Access.Can["deleteBoard"] || !snapshot.Access.Can["deleteList"] {
		t.Fatal("missing manager actions")
	}
	socket := connect(t, admin, base, path+"/live?since=0")
	initial := readFrame(t, socket, "access")
	if !initial.Can["deleteBoard"] || !initial.Can["deleteList"] {
		t.Fatal("missing initial live permissions")
	}
	readFrame(t, socket, "presence")
	readFrame(t, socket, "ready")
	owner.PatchJSON("/api/organizations/"+team.ID+"/members/"+member.MemberID, payload{"role": "member"}).AssertNoContent()
	updated := readFrame(t, socket, "access")
	if updated.Role != "member" || updated.Can["deleteBoard"] || updated.Can["deleteList"] || len(updated.Can) < 2 {
		t.Fatalf("stale access %+v", updated)
	}
	admin.PostJSON(path, payload{"type": "board.delete"}).AssertForbidden()
	admin.PostJSON(path, payload{"type": "list.delete", "id": view.Lists[0].ID}).AssertForbidden()
	admin.PostJSON(path, payload{"type": "board.rename", "title": "Roadmap", "role": "owner"}).AssertStatus(400)
	latest := admin.GetJSON(path).AssertOK().JSON[boards.Snapshot]()
	if latest.Board.Revision != 0 || latest.Access.Can["deleteList"] || len(latest.Lists) != len(view.Lists) {
		t.Fatalf("bad state after denials %+v", latest)
	}
	admin.PostJSON(path, payload{"type": "board.rename", "title": "Plan"}).AssertOK()
	readFrame(t, socket, "change")
	readFrame(t, socket, "ready")
	owner.AssertDatabaseCount("board_events", 1)
}
