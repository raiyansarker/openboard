package feature_test

import (
	"app/handlers/boards"
	"app/tests"
	"go.laravel.com/str"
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

func TestDirectoryAndContactsRespectOrganizationBoundaries(t *testing.T) {
	owner := tests.New(t)
	signIn(t, owner, "Athena")
	team := createTeam(t, owner, "Olympus")
	peer, member := join(t, owner, team, "Hermes", "member")
	view := createBoard(t, owner, "kanban")
	path := "/api/organizations/" + team.ID
	roster := "/api/boards/" + view.Board.ID + "/roster"
	peer.GetJSON(roster).AssertOK().AssertJSON([]payload{{"id": member.MemberID, "email": "hermes@example.org", "role": "member"}, {"id": team.MemberID, "name": "Athena"}})
	peer.GetJSON(path + "/invitations/mail").AssertForbidden()
	owner.GetJSON(path + "/invitations/mail").AssertOK().AssertJSON(payload{"enabled": false})
	other := createTeam(t, peer, "Troy")
	peer.GetJSON(roster).AssertNotFound()
	peer.GetJSON(path + "/boards").AssertOK().AssertJSON([]payload{{"id": view.Board.ID, "title": view.Board.Title}}).AssertDontSee("revision")
	if activeTeam(t, peer).ID != other.ID {
		t.Fatal("picker changed the active team")
	}
	owner.GetJSON("/api/organizations/" + other.ID + "/boards").AssertNotFound()
	outsider := owner.NewBrowser()
	signIn(t, outsider, "Paris")
	// A person with no team at all cannot reach a board, which is a refusal. A
	// team they are not part of is answered as missing, because naming it must
	// not confirm that it exists.
	outsider.GetJSON(roster).AssertForbidden()
	outsider.GetJSON(path + "/boards").AssertNotFound()
}

func TestPickerShowsCoversOnlyToMembersWithoutActivatingTeam(t *testing.T) {
	c := tests.New(t)
	signIn(t, c, "Atlas")
	team := createTeam(t, c, "First")
	view := createBoard(t, c, "blank")
	path := "/api/boards/" + view.Board.ID
	c.PostJSON(path, payload{"type": "board.design", "cover": "tide"}).AssertOK()
	upload(t, c, path, payload{"type": "board.cover"}, attached(str.ULID(), picture(t, 8))).AssertOK()
	other := createTeam(t, c, "Second")
	picker := "/api/organizations/" + team.ID + "/boards"
	cover := picker + "/" + view.Board.ID + "/cover"
	c.GetJSON(picker).AssertOK().AssertJSON([]payload{{"cover": "tide"}}).AssertDontSee("revision")
	c.WithoutRedirects().Get(cover).AssertFound().AssertRedirectContains(".png")
	c.Get("/api/organizations/" + other.ID + "/boards/" + view.Board.ID + "/cover").AssertNotFound()
	c.Get(path + "/cover").AssertNotFound()
	if activeTeam(t, c).ID != other.ID {
		t.Fatal("preview activated organization")
	}
	outsider := c.NewBrowser()
	signIn(t, outsider, "Paris")
	outsider.Get(cover).AssertNotFound()
}
