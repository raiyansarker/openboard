package feature_test

import (
	"app/handlers/boards"
	"app/tests"
	"testing"
	"time"
)

func guestEdit(cmd payload) payload { return payload{"type": "edit", "command": cmd} }

func TestGuestLinkOnlyGrantsItsRecipientTheReviewedAccess(t *testing.T) {
	owner := tests.New(t)
	signIn(t, owner, "Athena")
	team := createTeam(t, owner, "Olympus")
	guest := owner.NewBrowser()
	user := signIn(t, guest, "Hector")
	view := createBoard(t, owner, "kanban")
	card := addCard(t, owner, view, "Private roadmap")
	path := "/api/boards/" + view.Board.ID
	owner.PostJSON(path, post(card.ID, "Detail")).AssertOK()
	id := inviteGuest(t, owner, view.Board.ID, user.Email, "viewer")
	link := "/api/shared/" + id
	accept := payload{"type": "accept", "role": "viewer"}
	owner.GetJSON(link).AssertNotFound()
	owner.PostJSON(link, accept).AssertNotFound()
	guest.GetJSON("/api/shared").AssertOK().AssertJSON([]payload{{"id": id, "organization": team.Name, "accepted": false}})
	guest.GetJSON(link).AssertOK().AssertJSON(payload{"kind": "pending", "invitedBy": "Athena", "role": "viewer"}).AssertDontSee(card.Title).AssertDontSee(view.Board.ID)
	guest.GetJSON(discussion(link, card.ID)).AssertNotFound()
	guest.PostJSON(link, guestEdit(payload{"type": "list.create", "title": "Private", "color": "gray"})).AssertNotFound()
	guest.PostJSON(link, payload{"type": "accept", "role": "editor"}).AssertStatus(409)
	guest.PostJSON(link, payload{"type": "accept", "role": "viewer", "boardId": view.Board.ID}).AssertStatus(400)
	guest.PostJSON(link, accept).AssertOK().AssertJSON(payload{"ok": true})
	guest.PostJSON(link, accept).AssertStatus(409)
	guest.PostJSON(link, payload{"type": "decline"}).AssertStatus(409)
	guest.GetJSON(link).AssertOK().AssertJSON(payload{"kind": "accepted", "role": "viewer"}).AssertSee(card.Title).AssertDontSee(team.MemberID).AssertDontSee(view.Board.ID)
	guest.GetJSON(discussion(link, card.ID)).AssertOK().AssertSee("Detail").AssertDontSee(team.MemberID)
	guest.PostJSON(link, guestEdit(patch(card, payload{"title": "Changed"}))).AssertForbidden()
	guest.GetJSON("/api/shared").AssertOK().AssertJSON([]payload{{"id": id, "accepted": true}})
	owner.PostJSON(path+"/guests", payload{"type": "revoke", "id": id}).AssertOK()
	guest.GetJSON(link).AssertNotFound()
	guest.GetJSON(discussion(link, card.ID)).AssertNotFound()
	guest.GetJSON("/api/shared").AssertOK().AssertJSON([]payload{})
}

func TestEditorUsesTheSameCommandsWithoutWorkspaceRights(t *testing.T) {
	owner := tests.New(t)
	signIn(t, owner, "Athena")
	team := createTeam(t, owner, "Olympus")
	guest := owner.NewBrowser()
	user := signIn(t, guest, "Hector")
	other := createTeam(t, guest, "Troy")
	view := createBoard(t, owner, "kanban")
	card := addCard(t, owner, view, "Plan")
	elsewhere := createBoard(t, owner, "kanban")
	hidden := addCard(t, owner, elsewhere, "Hidden")
	path := "/api/boards/" + view.Board.ID
	id := inviteGuest(t, owner, view.Board.ID, user.Email, "editor")
	link := "/api/shared/" + id
	guest.PostJSON(link, payload{"type": "accept", "role": "editor"}).AssertOK()
	guest.GetJSON(path).AssertNotFound()
	guest.GetJSON(link).AssertOK().AssertDontSee(hidden.Title)
	for _, cmd := range []payload{
		{"type": "board.publish", "enabled": true}, {"type": "board.delete"}, {"type": "card.delete", "id": card.ID},
		{"type": "card.create", "listId": view.Lists[0].ID, "title": "Blocked", "assigneeId": nil},
		post(card.ID, "No"), patch(card, payload{"assigneeId": team.MemberID}), patch(card, payload{"title": "Allowed", "description": "Blocked"}),
	} {
		guest.PostJSON(link, guestEdit(cmd)).AssertForbidden()
	}
	guest.PostJSON(link, guestEdit(patch(hidden, payload{"completed": true}))).AssertNotFound()
	guest.PostJSON(link, guestEdit(patch(card, payload{"completed": true}))).AssertOK().AssertDontSee(view.Board.ID)
	guest.PostJSON(link, guestEdit(patch(card, payload{"completed": false}))).AssertStatus(409)
	guest.PostJSON(link, guestEdit(payload{"type": "card.create", "listId": view.Lists[1].ID, "title": "Open"})).AssertOK()
	updated := owner.GetJSON(path).AssertOK().JSON[boards.Snapshot]()
	if updated.Board.Revision != 3 || len(updated.Cards) != 2 || activeTeam(t, guest).ID != other.ID {
		t.Fatalf("invalid guest update: %+v", updated)
	}
	owner.PostJSON(path+"/guests", payload{"type": "role", "role": "viewer", "id": id}).AssertOK()
	guest.PostJSON(link, guestEdit(payload{"type": "card.move", "id": card.ID, "listId": view.Lists[2].ID, "beforeId": nil})).AssertForbidden()
	inviteID := invite(t, owner, team, user.Email, "member")
	guest.PostJSON("/api/invitations/"+inviteID+"/accept", payload{}).AssertNoContent()
	guest.GetJSON(link).AssertNotFound()
	guest.GetJSON(path).AssertOK()
	guest.PostJSON("/api/organizations/"+team.ID+"/leave", payload{}).AssertNoContent()
	guest.GetJSON(link).AssertNotFound()
}

func TestGuestDeclineAndExpiration(t *testing.T) {
	owner := tests.New(t)
	owner.FreezeSecond()
	signIn(t, owner, "Athena")
	createTeam(t, owner, "Olympus")
	board := createBoard(t, owner, "blank").Board.ID
	guest := owner.NewBrowser()
	user := signIn(t, guest, "Hector")
	declined := inviteGuest(t, owner, board, user.Email, "viewer")
	guest.PostJSON("/api/shared/"+declined, payload{"type": "decline"}).AssertOK()
	guest.GetJSON("/api/shared/" + declined).AssertNotFound()
	expired := inviteGuest(t, owner, board, user.Email, "viewer")
	owner.Travel(48 * time.Hour)
	signIn(t, guest, "Hector")
	guest.GetJSON("/api/shared/" + expired).AssertNotFound()
	guest.PostJSON("/api/shared/"+expired, payload{"type": "accept", "role": "viewer"}).AssertNotFound()
	guest.GetJSON("/api/shared").AssertOK().AssertJSON([]payload{})
}
