package feature_test

import (
	"context"
	"net/http"
	"strings"
	"testing"

	"github.com/coder/websocket"

	"app/tests"
	"go.laravel.com/laraveltest"
	"go.laravel.com/routing"
	"go.laravel.com/str"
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

// TestASeparateFrontendOriginIsAllowedWhenConfigured covers running the app
// without a development proxy: the browser is on one origin and the API on
// another, so the session cookie needs credentialed CORS and the board socket
// needs its origin allowed. Both are refused when nothing is configured.
func TestASeparateFrontendOriginIsAllowedWhenConfigured(t *testing.T) {
	const app = "https://app.example.test"
	c, base := tests.Server(t, laraveltest.Env(map[string]string{"FRONTEND_URL": app}))
	signIn(t, c, "Athena")
	createTeam(t, c, "Olympus")
	view := createBoard(t, c, "kanban")

	// A normal call carries the response headers that let the browser keep
	// the session cookie.
	response, err := http.NewRequest(http.MethodGet, base+"/api/session", nil)
	if err != nil {
		t.Fatal(err)
	}
	response.Header.Set("Origin", app)
	got, err := http.DefaultClient.Do(response)
	if err != nil {
		t.Fatal(err)
	}
	defer got.Body.Close()
	if allow := got.Header.Get("Access-Control-Allow-Origin"); allow != app {
		t.Fatalf("want %s allowed, got %q", app, allow)
	}
	if credentials := got.Header.Get("Access-Control-Allow-Credentials"); credentials != "true" {
		t.Fatalf("the session cookie needs credentials, got %q", credentials)
	}

	// The socket answers the page's own origin, and still refuses another.
	conn, _, err := websocket.Dial(context.Background(),
		"ws"+strings.TrimPrefix(base, "http")+"/api/boards/"+view.Board.ID+"/live",
		&websocket.DialOptions{HTTPHeader: socketHeaders(t, c, app)})
	if err != nil {
		t.Fatalf("the configured origin must reach the board socket: %v", err)
	}
	conn.CloseNow()
	refused, res, err := websocket.Dial(context.Background(),
		"ws"+strings.TrimPrefix(base, "http")+"/api/boards/"+view.Board.ID+"/live",
		&websocket.DialOptions{HTTPHeader: socketHeaders(t, c, "https://unrelated.example")})
	if refused != nil {
		refused.CloseNow()
	}
	if err == nil || res == nil || res.StatusCode != http.StatusForbidden {
		t.Fatalf("an unconfigured origin must be refused, got %v", err)
	}
}

func TestLocalPhotoRedirectKeepsMediaTypeAndFrontendOrigin(t *testing.T) {
	const frontend = "https://app.example.test"
	c := tests.New(t, laraveltest.Env(map[string]string{"FRONTEND_URL": frontend}))
	signIn(t, c, "Athena")
	createTeam(t, c, "Olympus")
	b := createBoard(t, c, "kanban")
	path := "/api/boards/" + b.Board.ID
	card := newCard(t, c, path, b.Lists[0].ID)
	id := str.ULID()
	upload(t, c, path, patch(card, payload{"photoCover": id}), attached(id, picture(t, 8))).AssertOK()
	location := c.WithoutRedirects().Get(path + "/cards/" + card.ID + "/photos/" + id).AssertStatus(302).Header.Get("Location")
	if !strings.Contains(location, ".png?") {
		t.Fatal("expected a signed PNG address")
	}
	allowed := c.NewBrowser().WithHeader("Origin", frontend).Get(location).AssertOK()
	if allowed.Header.Get("Content-Type") != "image/png" || allowed.Header.Get("Access-Control-Allow-Origin") != frontend || allowed.Header.Get("Access-Control-Allow-Credentials") != "true" {
		t.Fatal("configured frontend cannot load the signed photo")
	}
	refused := c.NewBrowser().WithHeader("Origin", "https://unrelated.example").Get(location)
	if refused.Header.Get("Access-Control-Allow-Origin") != "" {
		t.Fatal("unexpected origin allowed to read local media")
	}
}
