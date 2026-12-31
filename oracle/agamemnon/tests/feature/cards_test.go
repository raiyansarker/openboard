package feature_test

import (
	"strings"
	"testing"

	"app/handlers/boards"
	"app/tests"
	"go.laravel.com/db"
	"go.laravel.com/str"
)

func patch(card boards.Card, fields payload) payload {
	return payload{"type": "card.update", "id": card.ID, "version": card.Version, "fields": fields}
}

func TestCardDetailsSurviveMovesAndRejectStaleEdits(t *testing.T) {
	owner := tests.New(t)
	signIn(t, owner, "Athena")
	team := createTeam(t, owner, "Olympus")
	peer, member := join(t, owner, team, "Hera", "member")
	view := createBoard(t, owner, "kanban")
	path := "/api/boards/" + view.Board.ID
	initial := owner.PostJSON(path, payload{
		"type": "card.create", "listId": view.Lists[0].ID, "title": "Launch",
		"assigneeId": strings.ToUpper(member.MemberID), "dueDate": "2028-02-29", "cover": "bloom",
		"labels": []payload{{"name": "  Design  ", "color": "teal"}},
	}).AssertOK().JSON[frame]().Change.Card
	if initial.Version != 1 || initial.AssigneeID == nil || *initial.AssigneeID != member.MemberID || len(initial.Labels.V) != 1 || initial.Labels.V[0].Name != "Design" {
		t.Fatalf("bad creation %+v", initial)
	}
	peer.PostJSON(path, payload{"type": "card.move", "id": initial.ID, "listId": view.Lists[1].ID, "beforeId": nil}).AssertOK()
	item := str.ULID()
	edited := owner.PostJSON(path, patch(initial, payload{
		"description": "First steps\nFinish the docs.",
		"checklist":   []payload{{"id": item, "done": false, "text": "  Proofread  "}},
	})).AssertOK().JSON[frame]().Change.Card
	if edited.ListID != view.Lists[1].ID || edited.Version != 2 || edited.Cover == nil || *edited.Cover != "bloom" || edited.DueDate == nil || *edited.DueDate != "2028-02-29" || len(edited.Checklist.V) != 1 || edited.Checklist.V[0].Text != "Proofread" {
		t.Fatalf("move or fields lost %+v", edited)
	}
	peer.PostJSON(path, patch(initial, payload{"title": "Stale edit"})).AssertStatus(409)
	cleared := peer.PostJSON(path, patch(edited, payload{
		"cover": nil, "dueDate": nil, "assigneeId": nil, "labels": []payload{},
	})).AssertOK().JSON[frame]().Change.Card
	if cleared.AssigneeID != nil || cleared.Cover != nil || cleared.DueDate != nil || len(cleared.Labels.V) > 0 || cleared.Description != edited.Description || cleared.Checklist.V[0].ID != item || cleared.Title != "Launch" {
		t.Fatalf("bad patch %+v", cleared)
	}
	owner.AssertDatabaseCount("board_events", 4).AssertDatabaseHas("cards", db.Values{"id": initial.ID, "version": 3, "assignee_id": nil, "cover": nil})
}

func TestInvalidCardPatchesAreAtomic(t *testing.T) {
	owner := tests.New(t)
	signIn(t, owner, "Athena")
	createTeam(t, owner, "Olympus")
	outsider := owner.NewBrowser()
	signIn(t, outsider, "Hermes")
	other := createTeam(t, outsider, "Another")
	view := createBoard(t, owner, "kanban")
	path := "/api/boards/" + view.Board.ID
	initial := owner.PostJSON(path, payload{"type": "card.create", "listId": view.Lists[0].ID, "title": "Launch"}).AssertOK().JSON[frame]().Change.Card
	id := str.ULID()
	for _, fields := range []payload{
		{}, {"version": 1}, {"title": ""}, {"description": strings.Repeat("a", 8001)}, {"completed": nil},
		{"cover": "unknown"}, {"assigneeId": " padded "}, {"assigneeId": ""}, {"dueDate": "2027-02-29"}, {"dueDate": "2028-2-2"},
		{"labels": nil}, {"labels": []payload{{"name": "Red", "color": "green"}, {"name": " RED ", "color": "blue"}}},
		{"labels": []payload{{"name": "ok", "color": "peach"}}}, {"labels": []payload{{"name": "A", "color": "teal", "id": id}}},
		{"checklist": nil}, {"checklist": []payload{{"id": id, "text": "Missing done"}}},
		{"checklist": []payload{{"id": "not-an-id", "text": "Bad", "done": true}}},
		{"checklist": []payload{{"id": id, "text": "one", "done": true}, {"id": strings.ToUpper(id), "text": "two", "done": false}}},
	} {
		owner.PostJSON(path, patch(initial, fields)).AssertStatus(400)
	}
	// Another team's membership resolves to nobody here, which is a conflict with
	// the roster rather than a malformed request.
	owner.PostJSON(path, payload{"type": "card.create", "listId": initial.ListID, "assigneeId": other.MemberID, "title": "Cross-team"}).AssertStatus(409)
	owner.PostJSON(path, patch(initial, payload{"assigneeId": other.MemberID})).AssertStatus(409)
	owner.AssertDatabaseCount("board_events", 1).AssertDatabaseCount("cards", 1).AssertDatabaseHas("cards", db.Values{"id": initial.ID, "version": 1, "title": "Launch"})
}

func TestCompletionPreservesPosition(t *testing.T) {
	client := tests.New(t)
	signIn(t, client, "Hector")
	createTeam(t, client, "Troy")
	view := createBoard(t, client, "kanban")
	path := "/api/boards/" + view.Board.ID
	create := func(name string) boards.Card {
		return client.PostJSON(path, payload{"type": "card.create", "listId": view.Lists[0].ID, "title": name}).AssertOK().JSON[frame]().Change.Card
	}
	one := create("one")
	create("two")
	toggle := func(card boards.Card, done bool) boards.Card {
		return client.PostJSON(path, patch(card, payload{"completed": done})).AssertOK().JSON[frame]().Change.Card
	}
	done := toggle(one, true)
	if done.Position != one.Position || done.CompletedAt == nil || !done.Completed {
		t.Fatal("completion changed position or did not record the time")
	}
	create("three")
	again := toggle(done, true)
	if again.Position != done.Position {
		t.Fatal("a repeated save reshuffled the list")
	}
	reopened := toggle(again, false)
	if reopened.Position != one.Position || reopened.CompletedAt != nil || reopened.Completed {
		t.Fatal("reopening changed position or retained completion")
	}
}

func TestArchiveCompletedAndRestore(t *testing.T) {
	client := tests.New(t)
	signIn(t, client, "Hector")
	team := createTeam(t, client, "Troy")
	view := createBoard(t, client, "kanban")
	path := "/api/boards/" + view.Board.ID
	makeCard := func(list int, title string, done bool) boards.Card {
		card := client.PostJSON(path, payload{"type": "card.create", "listId": view.Lists[list].ID, "title": title, "assigneeId": team.MemberID}).AssertOK().JSON[frame]().Change.Card
		if done {
			return client.PostJSON(path, patch(card, payload{"completed": true})).AssertOK().JSON[frame]().Change.Card
		}
		return card
	}
	first := makeCard(0, "First", true)
	makeCard(0, "Open", false)
	second := makeCard(0, "Second", true)
	makeCard(1, "Elsewhere", true)
	client.PostJSON(path, payload{"type": "board.publish", "enabled": true}).AssertOK()
	public := "/api/public/" + publicationKey(t, client, path)
	client.NewBrowser().GetJSON(public).AssertOK().AssertSee(first.ID)
	client.GetJSON("/api/work").AssertOK().AssertSee(first.ID)
	archive := payload{"type": "list.archive-completed", "id": view.Lists[0].ID}
	client.PostJSON(path, archive).AssertOK()
	client.NewBrowser().GetJSON(public).AssertOK().AssertDontSee(first.ID).AssertDontSee(second.ID).AssertSee("Elsewhere")
	client.GetJSON("/api/work").AssertOK().AssertDontSee(first.ID).AssertSee("Elsewhere")
	saved := client.GetJSON(path).AssertOK().JSON[boards.Snapshot]()
	if len(saved.Cards) != 4 {
		t.Fatal("archiving lost cards")
	}
	for _, c := range saved.Cards {
		if (c.ArchivedAt != nil) != (c.ID == first.ID || c.ID == second.ID) {
			t.Fatal("wrong archived cards")
		}
	}
	client.PostJSON(path, archive).AssertStatus(409)
	client.PostJSON(path, patch(first, payload{"completed": false})).AssertStatus(409)
	restored := client.PostJSON(path, payload{"type": "card.restore", "id": first.ID, "version": first.Version + 1}).AssertOK().JSON[frame]().Change.Card
	client.NewBrowser().GetJSON(public).AssertOK().AssertSee(first.ID)
	client.GetJSON("/api/work").AssertOK().AssertSee(first.ID)
	if restored.ArchivedAt != nil || !restored.Completed || restored.CompletedAt == nil || restored.Position != first.Position || restored.Version != first.Version+2 {
		t.Fatal("restore changed card state")
	}
	client.PostJSON(path, payload{"type": "cards.restore-all", "revision": saved.Board.Revision}).AssertStatus(409)
	current := client.GetJSON(path).AssertOK().JSON[boards.Snapshot]()
	client.PostJSON(path, payload{"type": "cards.restore-all", "revision": current.Board.Revision}).AssertOK().AssertJSON(payload{"change": payload{"kind": "cards.restored", "ids": []string{second.ID}}})
	client.NewBrowser().GetJSON(public).AssertOK().AssertSee(second.ID)
	client.PostJSON(path, payload{"type": "cards.restore-all", "revision": current.Board.Revision + 1}).AssertStatus(409)

}

func TestArchiveDetailsAreReadOnlyAndPrivate(t *testing.T) {
	c := tests.New(t)
	signIn(t, c, "Athena")
	createTeam(t, c, "Olympus")
	view := createBoard(t, c, "kanban")
	path := "/api/boards/" + view.Board.ID
	card := newCard(t, c, path, view.Lists[0].ID)
	id := str.ULID()
	upload(t, c, path, payload{"type": "comment.create", "cardId": card.ID, "body": payload{"type": "doc", "content": []payload{photoIn(id, "Bug")}}}, attached(id, picture(t, 8))).AssertOK()
	c.PostJSON(path, payload{"type": "board.publish", "enabled": true}).AssertOK()
	public := "/api/public/" + publicationKey(t, c, path)
	guest := c.NewBrowser()
	user := signIn(t, guest, "Hector")
	shared := "/api/shared/" + inviteGuest(t, c, view.Board.ID, user.Email, "viewer")
	guest.PostJSON(shared, payload{"type": "accept", "role": "viewer"}).AssertOK()
	c.PostJSON(path, patch(card, payload{"completed": true})).AssertOK()
	c.PostJSON(path, payload{"type": "list.archive-completed", "id": card.ListID}).AssertOK()
	c.GetJSON(discussion(path, card.ID)).AssertOK().AssertSee("Bug")
	c.WithoutRedirects().Get(path + "/cards/" + card.ID + "/photos/" + id).AssertStatus(302)
	c.PostJSON(path, post(card.ID, "oops")).AssertNotFound()
	guest.GetJSON(discussion(shared, card.ID)).AssertNotFound()
	guest.WithoutRedirects().Get(shared + "/media/" + id).AssertNotFound()
	anon := c.NewBrowser()
	anon.GetJSON(discussion(public, card.ID)).AssertNotFound()
	anon.WithoutRedirects().Get(public + "/media/" + id).AssertNotFound()
}

func TestArchiveSingleOpenCard(t *testing.T) {
	c := tests.New(t)
	signIn(t, c, "Athena")
	createTeam(t, c, "Olympus")
	view := createBoard(t, c, "kanban")
	path := "/api/boards/" + view.Board.ID
	card := newCard(t, c, path, view.Lists[0].ID)
	cmd := payload{"type": "card.archive", "id": card.ID, "version": card.Version}
	archived := c.PostJSON(path, cmd).AssertOK().JSON[frame]().Change.Card
	if archived.ArchivedAt == nil || archived.Completed || archived.Version != card.Version+1 {
		t.Fatal("unexpected archive result")
	}
	c.PostJSON(path, cmd).AssertNotFound()
	restored := c.PostJSON(path, payload{"type": "card.restore", "id": card.ID, "version": archived.Version}).AssertOK().JSON[frame]().Change.Card
	if restored.ArchivedAt != nil || restored.Completed || restored.Position != card.Position {
		t.Fatal("restoring changed open card")
	}
	c.PostJSON(path, cmd).AssertNotFound()
}

func TestUndoArchiveOnlyRestoresThatBatch(t *testing.T) {
	c := tests.New(t)
	signIn(t, c, "Athena")
	createTeam(t, c, "Olympus")
	view := createBoard(t, c, "kanban")
	path := "/api/boards/" + view.Board.ID
	list := view.Lists[0].ID
	archive := payload{"type": "list.archive-completed", "id": list}
	complete := func() boards.Card {
		card := newCard(t, c, path, list)
		return c.PostJSON(path, patch(card, payload{"completed": true})).AssertOK().JSON[frame]().Change.Card
	}
	earlier := complete()
	c.PostJSON(path, archive).AssertOK()
	complete()
	complete()
	batch := c.PostJSON(path, archive).AssertOK().JSON[frame]()
	newCard(t, c, path, list)
	undo := payload{"type": "cards.undo-archive", "revision": batch.Board.Revision}
	c.PostJSON(path, undo).AssertOK().AssertJSON(payload{"change": payload{"kind": "cards.restored"}})
	c.PostJSON(path, undo).AssertStatus(409)
	saved := c.GetJSON(path).AssertOK().JSON[boards.Snapshot]()
	for _, card := range saved.Cards {
		if (card.ArchivedAt != nil) != (card.ID == earlier.ID) {
			t.Fatal("undo restored the wrong batch")
		}
	}
}
