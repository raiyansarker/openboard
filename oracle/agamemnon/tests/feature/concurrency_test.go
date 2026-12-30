package feature_test

import (
	"fmt"
	"sync"
	"testing"

	"app/handlers/boards"
	"app/tests"
	"go.laravel.com/db"
	"go.laravel.com/webtest"
)

func TestConcurrentBoardWritersCommitUniquePositionsAndRevisions(t *testing.T) {
	owner, _ := tests.Server(t)
	signIn(t, owner, "Athena")
	team := createTeam(t, owner, "Olympus")
	member, _ := join(t, owner, team, "Hector", "member")
	view := createBoard(t, owner, "kanban")
	path := "/api/boards/" + view.Board.ID
	const writes = 12
	var responses [writes]*webtest.Response
	var group sync.WaitGroup
	start := make(chan struct{})
	for i := range writes {
		client := owner
		if i%2 == 1 {
			client = member
		}
		group.Go(func() {
			<-start
			responses[i] = client.PostJSON(path, payload{
				"type": "card.create", "title": fmt.Sprintf("Item %d", i), "listId": view.Lists[0].ID,
			})
		})
	}
	close(start)
	group.Wait()
	revisions := make(map[int64]bool)
	for i, res := range responses {
		change := res.AssertOK().JSON[frame]()
		revision := change.Board.Revision
		if revisions[revision] || revision < 1 || revision > writes || change.Change.Card.Title != fmt.Sprintf("Item %d", i) {
			t.Fatalf("unexpected acknowledgment %+v", change)
		}
		revisions[revision] = true
	}
	snapshot := member.GetJSON(path).AssertOK().JSON[boards.Snapshot]()
	if snapshot.Board.Revision != writes || len(snapshot.Cards) != writes {
		t.Fatalf("lost updates %+v", snapshot)
	}
	for i, card := range snapshot.Cards {
		if i > 0 && card.Position <= snapshot.Cards[i-1].Position {
			t.Fatal("positions are not strictly ordered")
		}
	}
	owner.AssertDatabaseCount("board_events", writes)
}

func TestSimultaneousInvitationAcceptanceCreatesOneMembership(t *testing.T) {
	owner, _ := tests.Server(t)
	signIn(t, owner, "Athena")
	team := createTeam(t, owner, "Olympus")
	first, second := owner.NewBrowser(), owner.NewBrowser()
	user := signIn(t, first, "Hermes")
	signIn(t, second, "Hermes")
	id := invite(t, owner, team, user.Email, "member")
	path := "/api/invitations/" + id + "/accept"
	start := make(chan struct{})
	result := make(chan int, 2)
	for _, client := range []*webtest.Client{first.Client, second.Client} {
		go func() { <-start; result <- client.PostJSON(path, payload{}).Status }()
	}
	close(start)
	a, b := <-result, <-result
	if !(a == 204 && b == 404 || a == 404 && b == 204) {
		t.Fatalf("expected one accepted invitation, got %d and %d", a, b)
	}
	owner.AssertDatabaseCount("memberships", 2).AssertDatabaseCount("invitations", 0).AssertDatabaseHas("memberships", db.Values{
		"organization_id": team.ID, "user_id": user.ID, "role": "member",
	})
}
