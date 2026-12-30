package feature_test

import (
	"app/handlers/boards"
	"app/tests"
	"testing"
)

func TestDirectoryHasOrderedListCountsIncludingEmptyLists(t *testing.T) {
	c := tests.New(t)
	signIn(t, c, "Athena")
	createTeam(t, c, "Other")
	createBoard(t, c, "kanban")
	team := createTeam(t, c, "Olympus")
	empty := createBoard(t, c, "blank")
	view := createBoard(t, c, "kanban")
	card := addCard(t, c, view, "Done")
	path := "/api/boards/" + view.Board.ID
	c.PostJSON(path, patch(card, payload{"completed": true})).AssertOK()
	addCard(t, c, view, "Not done")
	c.PostJSON(path, payload{"type": "list.move", "id": view.Lists[2].ID, "beforeId": view.Lists[0].ID}).AssertOK()
	entries := c.GetJSON("/api/boards?organizationId=" + team.ID).AssertOK().JSON[[]boards.DirectoryEntry]()
	if len(entries) != 2 {
		t.Fatalf("wrong directory %+v", entries)
	}
	for _, entry := range entries {
		if entry.ID == empty.Board.ID {
			if entry.Lists.V == nil || len(entry.Lists.V) != 0 {
				t.Fatal("blank board should have no lists")
			}
			continue
		}
		lists := entry.Lists.V
		if entry.ID != view.Board.ID || len(lists) != 4 || lists[0].ID != view.Lists[2].ID || lists[0].Total != 0 ||
			lists[1].ID != view.Lists[0].ID || lists[1].Total != 2 || lists[1].Completed != 1 {
			t.Fatalf("wrong list summaries %+v", entry)
		}
	}
}
