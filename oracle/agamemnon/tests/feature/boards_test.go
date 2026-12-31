package feature_test

import (
	"strings"
	"testing"

	"app/handlers/boards"
	"app/tests"
	"go.laravel.com/db"
	"go.laravel.com/laraveltest"
	"go.laravel.com/routing"
	"go.laravel.com/str"
)

func createBoard(t *testing.T, c *laraveltest.Client, template string) boards.Snapshot {
	t.Helper()
	snapshot := c.PostJSON("/api/boards", payload{"title": "  Roadmap  ", "template": template}).AssertStatus(201).JSON[boards.Snapshot]()
	if snapshot.Board.Title != "Roadmap" || !routing.ULID(snapshot.Board.ID) || !routing.ULID(snapshot.OrganizationID) || !routing.ULID(snapshot.Access.ID) || snapshot.Board.Revision != 0 {
		t.Fatalf("invalid board snapshot %+v", snapshot)
	}
	if snapshot.Lists == nil || snapshot.Cards == nil || len(snapshot.Cards) != 0 {
		t.Fatalf("expected initialized lists and empty cards %+v", snapshot)
	}
	if template == "blank" && len(snapshot.Lists) != 0 || template == "kanban" && len(snapshot.Lists) != 4 {
		t.Fatalf("unexpected template %+v", snapshot.Lists)
	}
	for i, list := range snapshot.Lists {
		if !routing.ULID(list.ID) || list.BoardID != snapshot.Board.ID || (i > 0 && list.Position <= snapshot.Lists[i-1].Position) {
			t.Fatalf("invalid list %+v", list)
		}
	}
	return snapshot
}

func TestBoardSnapshotsMatchCommittedEvents(t *testing.T) {
	client := tests.New(t)
	signIn(t, client, "Athena")
	team := createTeam(t, client, "Olympus")
	view := createBoard(t, client, "blank")
	path := "/api/boards/" + view.Board.ID
	if view.Access.ID != team.MemberID || view.OrganizationID != team.ID {
		t.Fatalf("wrong access %+v", view)
	}
	client.PostJSON(path, payload{"type": "board.rename", "title": "Quarterly goals"}).AssertOK()
	client.PostJSON(path, payload{"type": "list.create", "title": "Launch", "color": "violet"}).AssertOK()
	first := client.GetJSON(path).AssertOK().JSON[boards.Snapshot]()
	if len(first.Lists) != 1 || first.Lists[0].Icon != "none" {
		t.Fatalf("missing created list %+v", first)
	}
	for _, title := range []string{"Draft", "Review"} {
		client.PostJSON(path, payload{"type": "card.create", "listId": strings.ToUpper(first.Lists[0].ID), "title": title}).AssertOK()
	}
	current := client.GetJSON(path).AssertOK().JSON[boards.Snapshot]()
	if current.Board.Title != "Quarterly goals" || current.Board.Revision != 4 || len(current.Cards) != 2 {
		t.Fatalf("wrong final snapshot %+v", current)
	}
	if current.Cards[0].Title != "Draft" || current.Cards[1].Title != "Review" || current.Cards[0].Position >= current.Cards[1].Position {
		t.Fatal("card order changed")
	}
	for _, card := range current.Cards {
		if !routing.ULID(card.ID) || card.Version != 1 || card.ListID != first.Lists[0].ID || card.BoardID != view.Board.ID || card.Checklist.V == nil || card.Labels.V == nil {
			t.Fatalf("incorrect new card %+v", card)
		}
	}
	client.AssertDatabaseCount("board_events", 4).AssertDatabaseHas("board_events", db.Values{"board_id": view.Board.ID, "revision": 4})
}

func TestMalformedCommandsAndCrossBoardListsRollBack(t *testing.T) {
	c := tests.New(t)
	signIn(t, c, "Atlas")
	createTeam(t, c, "Olympus")
	a, b := createBoard(t, c, "kanban"), createBoard(t, c, "kanban")
	path := "/api/boards/" + a.Board.ID
	for _, input := range []payload{
		{"type": "invalid"},
		{"type": "list.create", "title": "x", "color": "not-a-color"},
		{"type": "board.rename", "title": " "},
		{"type": "board.rename", "title": "Hack", "owner": true},
		{"type": "card.create", "listId": "invalid", "title": "Card"},
		{"type": "card.create", "listId": a.Lists[0].ID, "title": strings.Repeat("🌲", 121)},
	} {
		c.PostJSON(path, input).AssertStatus(400)
	}
	c.PostJSON(path, payload{"type": "card.create", "listId": b.Lists[0].ID, "title": "Other board"}).AssertNotFound()
	c.PostJSON(path, payload{"type": "card.create", "listId": str.ULID(), "title": "Missing list"}).AssertNotFound()
	c.AssertDatabaseCount("board_events", 0).AssertDatabaseCount("cards", 0).AssertDatabaseHas("boards", db.Values{"id": a.Board.ID, "revision": 0})
}

func TestInactiveTeamsAndOutsidersCannotReadOrWriteBoards(t *testing.T) {
	owner := tests.New(t)
	signIn(t, owner, "Atlas")
	team := createTeam(t, owner, "Olympus")
	view := createBoard(t, owner, "kanban")
	path := "/api/boards/" + view.Board.ID
	outsider := owner.NewBrowser()
	signIn(t, outsider, "Hermes")
	createTeam(t, outsider, "Delphi")
	createTeam(t, owner, "Troy")
	for _, c := range []*laraveltest.Client{owner, outsider} {
		c.GetJSON(path).AssertNotFound()
		c.PostJSON(path, payload{"type": "board.rename", "title": "Unauthorized"}).AssertNotFound()
		c.WithHeader("Origin", "http://localhost").GetJSON(path + "/live").AssertNotFound()
		if list := c.GetJSON("/api/boards").AssertOK().JSON[[]boards.Board](); len(list) != 0 {
			t.Fatal("another team's board leaked into the directory")
		}
	}
	outsider.GetJSON(path + "/organization").AssertNotFound()
	owner.GetJSON(path + "/organization").AssertOK().AssertJSON(payload{"id": team.ID, "name": team.Name})
	stale := "/api/boards?organizationId=" + team.ID
	owner.GetJSON(stale).AssertStatus(409)
	owner.PostJSON(stale, payload{"title": "Stale form"}).AssertStatus(409)
	owner.AssertDatabaseCount("boards", 1).AssertDatabaseCount("board_events", 0)
	owner.PostJSON("/api/organizations/"+team.ID+"/activate", payload{}).AssertNoContent()
	owner.GetJSON(path).AssertOK()
	owner.GetJSON(path + "/live").AssertForbidden()
	owner.WithHeader("Origin", "http://localhost").GetJSON(path + "/live?since=-1").AssertStatus(400)
}

func TestBoardRequestsEnforceTheCommandShape(t *testing.T) {
	c := tests.New(t)
	signIn(t, c, "Athena")
	createTeam(t, c, "Olympus")
	for _, body := range []payload{
		{"title": "Launch", "template": nil},
		{"title": "Launch", "template": "empty"},
		{"title": "Launch", "organizationId": str.ULID()},
	} {
		c.PostJSON("/api/boards", body).AssertStatus(400)
	}
	view := createBoard(t, c, "kanban")
	path := "/api/boards/" + view.Board.ID
	for _, body := range []payload{
		{"type": "board.rename", "title": "X", "icon": ""},
		{"type": "board.rename", "Title": "X"},
		{"type": "list.create", "title": "X", "color": "rose", "icon": nil},
		{"type": "list.move", "id": view.Lists[0].ID, "beforeId": nil, "listId": nil},
		{"type": "card.create", "title": "X", "listId": view.Lists[0].ID, "color": ""},
	} {
		c.PostJSON(path, body).AssertStatus(400)
	}
	c.PostBody(path, "text/plain", []byte("invalid")).AssertStatus(415)
	c.PostJSON(path, payload{"type": "board.rename", "title": strings.Repeat("x", 129<<10)}).AssertStatus(413)
	c.AssertDatabaseCount("boards", 1).AssertDatabaseCount("board_events", 0)
}

func TestExplicitBoardGuardsNeverFallBackToAnUnguardedRequest(t *testing.T) {
	c := tests.New(t)
	signIn(t, c, "Hector")
	team := createTeam(t, c, "Troy")
	board := createBoard(t, c, "blank").Board
	for _, query := range []string{"organizationId=", "organizationId=wrong", "organizationId=" + team.ID + "&organizationId=" + team.ID} {
		c.GetJSON("/api/boards?" + query).AssertStatus(400)
		c.PostJSON("/api/boards?"+query, payload{"title": "Wrong board"}).AssertStatus(400)
	}
	// The browser client names the organization in a header instead of a query
	// field, and the same selection rules apply to it.
	selected := c.WithHeader("X-OpenBoard-Organization", team.ID)
	selected.GetJSON("/api/boards").AssertOK()
	selected.PostJSON("/api/boards", payload{"title": "From the header"}).AssertStatus(201)
	c.WithHeader("X-OpenBoard-Organization", "wrong").GetJSON("/api/boards").AssertStatus(400)
	c.WithHeader("X-OpenBoard-Organization", str.ULID()).GetJSON("/api/boards").AssertStatus(409)
	c.WithHeader("X-OpenBoard-Organization", str.ULID()).PostJSON("/api/boards", payload{"title": "Wrong team"}).AssertStatus(409)
	for _, query := range []string{"since=", "since=invalid", "since=0&since=2", "since=-1"} {
		c.WithHeader("Origin", "http://localhost").GetJSON("/api/boards/" + board.ID + "/live?" + query).AssertStatus(400)
	}
	// Two: the fixture board, and the one the header selection created.
	c.AssertDatabaseCount("boards", 2)
}

func TestPickerCreatesAndOpensBoardOnlyForMembers(t *testing.T) {
	owner := tests.New(t)
	signIn(t, owner, "Atlas")
	target := createTeam(t, owner, "Olympus")
	createTeam(t, owner, "Troy")
	current := createBoard(t, owner, "blank")
	path := "/api/organizations/" + target.ID + "/boards"
	outsider := owner.NewBrowser()
	signIn(t, outsider, "Hermes")
	outsider.PostJSON(path, payload{"title": "Denied"}).AssertNotFound()
	owner.PostJSON(path, payload{"title": ""}).AssertStatus(400)
	owner.GetJSON("/api/boards/" + current.Board.ID).AssertOK()
	view := owner.PostJSON(path, payload{"title": "Launch"}).AssertStatus(201).JSON[boards.Snapshot]()
	if view.OrganizationID != target.ID || len(view.Lists) != 4 {
		t.Fatal("unexpected board destination or template")
	}
	owner.GetJSON("/api/boards/" + view.Board.ID).AssertOK()
	owner.GetJSON("/api/boards/" + current.Board.ID).AssertNotFound()
	owner.AssertDatabaseCount("boards", 2)
}
