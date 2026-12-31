package feature_test

import (
	"strings"
	"testing"

	"app/tests"
	"go.laravel.com/db"
	"go.laravel.com/laraveltest"
	"go.laravel.com/routing"
)

func inviteGuest(t *testing.T, c *laraveltest.Client, board, email, role string) string {
	t.Helper()
	offer := c.PostJSON("/api/boards/"+board+"/guests", payload{"type": "invite", "email": strings.ToUpper(email), "role": role}).
		AssertStatus(201).AssertJSON(payload{"mail": "disabled"}).JSON[struct {
		ID string `json:"id"`
	}]()
	if !routing.ULID(offer.ID) {
		t.Fatal("guest offer missing ULID")
	}
	return offer.ID
}

func TestGuestManagementRequiresManagerOfTheSelectedBoard(t *testing.T) {
	owner := tests.New(t)
	user := signIn(t, owner, "Athena")
	team := createTeam(t, owner, "Olympus")
	peer, _ := join(t, owner, team, "Hermes", "member")
	admin, manager := join(t, owner, team, "Ares", "admin")
	view := createBoard(t, owner, "kanban")
	path := "/api/boards/" + view.Board.ID + "/guests"
	other := "/api/boards/" + createBoard(t, owner, "blank").Board.ID + "/guests"
	invite := payload{"type": "invite", "email": "reader@example.org", "role": "viewer"}
	peer.GetJSON(path).AssertForbidden()
	peer.PostJSON(path, invite).AssertForbidden()
	owner.PostJSON(path, payload{"type": "invite", "email": user.Email, "role": "editor"}).AssertStatus(409)
	for _, body := range []payload{
		{"type": "invite", "email": "invalid", "role": "editor"},
		{"type": "invite", "email": "reader@example.org", "role": "admin"},
		{"type": "invite", "email": "reader@example.org", "role": "viewer", "userId": user.ID},
		{"type": "role", "role": "admin"},
	} {
		owner.PostJSON(path, body).AssertStatus(400)
	}
	owner.PostJSON(path, payload{"type": "invite", "email": strings.Repeat("x", 2050), "role": "viewer"}).AssertStatus(413)
	id := inviteGuest(t, admin, view.Board.ID, "reader@example.org", "viewer")
	owner.PostJSON(path, invite).AssertStatus(409)
	update := payload{"type": "role", "id": id, "role": "editor"}
	owner.PostJSON(other, update).AssertNotFound()
	owner.PostJSON(path, update).AssertOK()
	admin.GetJSON(path).AssertOK().AssertJSON(payload{"mailEnabled": false, "guests": []payload{
		{"id": id, "accepted": false, "role": "editor", "email": "reader@example.org"},
	}}).AssertDontSee(manager.MemberID)
	owner.PatchJSON("/api/organizations/"+team.ID+"/members/"+manager.MemberID, payload{"role": "member"}).AssertNoContent()
	admin.GetJSON(path).AssertForbidden()
	owner.AssertDatabaseCount("board_guests", 0)
	newID := inviteGuest(t, owner, view.Board.ID, "reader@example.org", "viewer")
	owner.PostJSON(path, payload{"type": "revoke", "id": newID}).AssertOK()
	owner.AssertDatabaseCount("board_guests", 0).AssertDatabaseCount("board_events", 0)
	expired := inviteGuest(t, owner, view.Board.ID, "reader@example.org", "editor")
	if _, err := db.Exec(owner.Context(), "UPDATE board_guests SET expires_at=0 WHERE id=?", expired); err != nil {
		t.Fatal(err)
	}
	owner.GetJSON(path).AssertOK().AssertJSONCount("guests", 0)
	if inviteGuest(t, owner, view.Board.ID, "reader@example.org", "editor") == expired {
		t.Fatal("expired offer reused")
	}
	createTeam(t, owner, "Other")
	owner.GetJSON(path).AssertNotFound()
	owner.PostJSON(path, invite).AssertNotFound()
}
