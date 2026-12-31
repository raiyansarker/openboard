package feature_test

import (
	"fmt"
	"strings"
	"testing"

	"app/handlers/boards"
	"app/tests"
	"go.laravel.com/db"
	"go.laravel.com/laraveltest"
	"go.laravel.com/routing"
)

func addCard(t *testing.T, c *laraveltest.Client, view boards.Snapshot, title string) boards.Card {
	t.Helper()
	return c.PostJSON("/api/boards/"+view.Board.ID, payload{"type": "card.create", "listId": view.Lists[0].ID, "title": title}).AssertOK().JSON[frame]().Change.Card
}

func post(cardID, body string) payload {
	return payload{"type": "comment.create", "cardId": cardID, "body": document(paragraph(text(body)))}
}

func discussion(path, id string) string { return path + "/cards/" + id + "/comments" }

func TestDiscussionIdentityThreadsAndOwnership(t *testing.T) {
	owner := tests.New(t)
	signIn(t, owner, "Athena")
	team := createTeam(t, owner, "Olympus")
	peer, member := join(t, owner, team, "Hera", "member")
	view := createBoard(t, owner, "kanban")
	card := addCard(t, owner, view, "Release")
	path := "/api/boards/" + view.Board.ID
	comments := discussion(path, card.ID)
	spoof := post(card.ID, "Ready")
	spoof["author"] = "Athena"
	peer.PostJSON(path, spoof).AssertStatus(400)
	peer.PostJSON(path, post(card.ID, " \t")).AssertStatus(400)
	posted := peer.PostJSON(path, post(card.ID, "Ready")).AssertOK().JSON[frame]().Change.Card
	if posted.CommentCount != 1 || posted.CommentsRevision != 2 || posted.Version != card.Version {
		t.Fatalf("wrong card counters %+v", posted)
	}
	page := owner.GetJSON(comments).AssertOK().JSON[boards.CommentPage]()
	if page.More || len(page.Items) != 1 {
		t.Fatalf("unexpected comments %+v", page)
	}
	root := page.Items[0]
	if root.Author != "Hera" || *root.MemberID != member.MemberID || root.Can["delete"] || !root.Can["reply"] || !routing.ULID(root.ID) || root.Reactions.V == nil {
		t.Fatalf("bad comment metadata %+v", root)
	}
	del := payload{"type": "comment.delete", "cardId": card.ID, "id": root.ID}
	owner.PostJSON(path, del).AssertForbidden()
	reply := post(card.ID, "First reply")
	reply["parentId"] = root.ID
	owner.PostJSON(path, reply).AssertOK()
	reply["parentId"] = owner.GetJSON(comments).AssertOK().JSON[boards.CommentPage]().Items[0].ID
	peer.PostJSON(path, reply).AssertOK()
	page = peer.GetJSON(discussion(path, strings.ToUpper(card.ID))).AssertOK().JSON[boards.CommentPage]()
	if len(page.Items) != 3 || *page.Items[0].ParentID != root.ID || *page.Items[1].ParentID != root.ID || !page.Items[2].Can["delete"] {
		t.Fatalf("wrong reply thread %+v", page)
	}
	edited := owner.PostJSON(path, patch(card, payload{"title": "Ready"})).AssertOK().JSON[frame]().Change.Card
	if edited.CommentCount != 3 || edited.CommentsRevision != 4 || edited.Version != 2 {
		t.Fatalf("concurrent edit lost discussion %+v", edited)
	}
	removed := peer.PostJSON(path, del).AssertOK().JSON[frame]().Change.Card
	if removed.CommentCount != 2 || removed.CommentsRevision != 6 || removed.Version != 2 {
		t.Fatalf("wrong counters after removal %+v", removed)
	}
	page = peer.GetJSON(comments).AssertOK().JSON[boards.CommentPage]()
	if len(page.Items) != 2 || page.Items[0].ParentID != nil || page.Items[1].ParentID != nil {
		t.Fatal("removing a root should preserve both replies")
	}
	owner.AssertDatabaseCount("board_events", 6)
}

func TestDiscussionReactionsAndDeparture(t *testing.T) {
	owner := tests.New(t)
	signIn(t, owner, "Athena")
	team := createTeam(t, owner, "Olympus")
	peer, member := join(t, owner, team, "Hector", "admin")
	view := createBoard(t, owner, "kanban")
	card := addCard(t, owner, view, "Release")
	path := "/api/boards/" + view.Board.ID
	comments := discussion(path, card.ID)
	peer.PostJSON(path, post(card.ID, "Hello")).AssertOK()
	id := owner.GetJSON(comments).AssertOK().JSON[boards.CommentPage]().Items[0].ID
	react := func(emoji string, on bool) payload {
		return payload{"type": "comment.react", "id": id, "cardId": card.ID, "emoji": emoji, "on": on}
	}
	peer.PostJSON(path, react("!", true)).AssertStatus(400)
	peer.PostJSON(path, react("👍", true)).AssertOK()
	peer.PostJSON(path, react("🎉", true)).AssertOK()
	peer.PostJSON(path, react("👍", false)).AssertOK()
	owner.PostJSON(path, react("❤️", true)).AssertOK()
	comment := owner.GetJSON(comments).AssertOK().JSON[boards.CommentPage]().Items[0]
	byMember := map[string]string{}
	for _, reaction := range comment.Reactions.V {
		byMember[reaction.MemberID] = reaction.Emoji
	}
	if len(comment.Reactions.V) != 2 || byMember[member.MemberID] != "🎉" || byMember[team.MemberID] != "❤️" {
		t.Fatalf("bad reaction state %+v", comment)
	}
	owner.PostJSON(path, patch(card, payload{"assigneeId": member.MemberID})).AssertOK()
	owner.DeleteJSON("/api/organizations/" + team.ID + "/members/" + member.MemberID).AssertNoContent()
	// A removed member has no team to read from, so the answer is a refusal
	// rather than a board that cannot be found.
	peer.GetJSON(comments).AssertForbidden()
	after := owner.GetJSON(path).AssertOK().JSON[boards.Snapshot]()
	// The board moves once so subscribers refetch, and each thread keeps its
	// place in the log, but the cards themselves are not rewritten.
	if after.Board.Revision != 8 || after.Cards[0].Version != 2 || after.Cards[0].CommentsRevision != 8 {
		t.Fatalf("departure should invalidate each affected board once %+v", after)
	}
	comment = owner.GetJSON(comments).AssertOK().JSON[boards.CommentPage]().Items[0]
	if comment.MemberID != nil || comment.Author != "Hector" || comment.Can["delete"] || len(comment.Reactions.V) != 1 {
		t.Fatalf("stale membership %+v", comment)
	}
	owner.PostJSON(path, payload{"type": "card.delete", "id": card.ID}).AssertOK()
	owner.AssertDatabaseCount("comments", 0).AssertDatabaseCount("comment_reactions", 0)
}

func TestDiscussionScopeAndStablePages(t *testing.T) {
	owner := tests.New(t)
	signIn(t, owner, "Athena")
	createTeam(t, owner, "Olympus")
	outsider := owner.NewBrowser()
	signIn(t, outsider, "Hector")
	createTeam(t, outsider, "Troy")
	view := createBoard(t, owner, "kanban")
	card := addCard(t, owner, view, "Release")
	other := addCard(t, owner, view, "Review")
	elsewhere := createBoard(t, owner, "kanban")
	path := "/api/boards/" + view.Board.ID
	comments := discussion(path, card.ID)
	outsider.GetJSON(comments).AssertNotFound()
	outsider.PostJSON(path, post(card.ID, "no")).AssertNotFound()
	owner.GetJSON(discussion("/api/boards/"+elsewhere.Board.ID, card.ID)).AssertNotFound()
	owner.PostJSON("/api/boards/"+elsewhere.Board.ID, post(card.ID, "no")).AssertNotFound()
	owner.GetJSON(comments + "?before=-1").AssertStatus(400)
	owner.GetJSON(comments + "?before=bad").AssertStatus(400)
	for i := range 31 {
		owner.PostJSON(path, post(card.ID, fmt.Sprintf("Item %d", i))).AssertOK()
	}
	page := owner.GetJSON(comments).AssertOK().JSON[boards.CommentPage]()
	if !page.More || len(page.Items) != 30 || page.Items[0].Revision != 33 {
		t.Fatalf("bad first page %d, more %v", len(page.Items), page.More)
	}
	first := page.Items[0]
	bad := post(other.ID, "wrong card")
	bad["parentId"] = first.ID
	owner.PostJSON(path, bad).AssertNotFound()
	owner.PostJSON(path, payload{"type": "comment.delete", "cardId": other.ID, "id": first.ID}).AssertNotFound()
	owner.PostJSON(path, payload{"type": "comment.react", "cardId": other.ID, "id": first.ID, "emoji": "👍", "on": true}).AssertNotFound()
	owner.PostJSON(path, post(card.ID, "New")).AssertOK()
	page = owner.GetJSON(fmt.Sprintf("%s?before=%d", comments, page.Items[29].Revision)).AssertOK().JSON[boards.CommentPage]()
	if page.More || len(page.Items) != 1 || page.Items[0].Revision != 3 {
		t.Fatalf("bad final page %+v", page)
	}
	owner.AssertDatabaseHas("cards", db.Values{"id": card.ID, "version": 1, "comment_count": 32, "comments_revision": 34})
	owner.AssertDatabaseCount("board_events", 34)
}
