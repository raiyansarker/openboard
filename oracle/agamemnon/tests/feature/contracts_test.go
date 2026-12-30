package feature_test

import (
	"testing"

	"app/tests"
	"go.laravel.com/routing"
)

// This file pins the response contracts Odysseus reads. Each one is a piece of
// frontend behaviour that works only if the API answers in a particular shape,
// so a change here breaks a screen without failing any SQL assertion.

// TestCardCreationReturnsTheCardItCreated pins "Add and open".
//
// new-card.tsx calls submit and reads { change } from the event: it opens the
// new card only when change.kind is "card.put", using change.card.id. If the
// endpoint answered with something else, adding a card would still work while
// the "Add and open" button and Mod+Enter silently stopped opening anything.
func TestCardCreationReturnsTheCardItCreated(t *testing.T) {
	c := tests.New(t)
	signIn(t, c, "Athena")
	createTeam(t, c, "Olympus")
	view := createBoard(t, c, "kanban")

	created := c.PostJSON("/api/boards/"+view.Board.ID, payload{
		"type":   "card.create",
		"listId": view.Lists[0].ID,
		"title":  "Draft",
	}).AssertOK().JSON[frame]()

	if created.Change.Kind != "card.put" {
		t.Fatalf("the board screen opens a new card on card.put, got %q", created.Change.Kind)
	}
	card := created.Change.Card
	if !routing.ULID(card.ID) || card.BoardID != view.Board.ID || card.ListID != view.Lists[0].ID || card.Title != "Draft" {
		t.Fatalf("the change must carry the created card, got %+v", card)
	}
	// The same identifier must name the card the board later reads, or the
	// editor would open on nothing.
	snapshot := c.GetJSON("/api/boards/" + view.Board.ID).AssertOK().JSON[map[string]any]()
	cards, ok := snapshot["cards"].([]any)
	if !ok || len(cards) != 1 {
		t.Fatalf("expected one stored card, got %v", snapshot["cards"])
	}
	if stored, ok := cards[0].(map[string]any); !ok || stored["id"] != card.ID {
		t.Fatalf("the change named %s but the board holds %v", card.ID, cards[0])
	}
}
