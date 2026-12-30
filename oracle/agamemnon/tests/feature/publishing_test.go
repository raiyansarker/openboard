package feature_test

import (
	"testing"

	"app/tests"
	"go.laravel.com/db"
	"go.laravel.com/laraveltest"
)

func publicationKey(t *testing.T, c *laraveltest.Client, path string) string {
	t.Helper()
	record := c.GetJSON(path+"/sharing").AssertOK().AssertHeader("Cache-Control", "private, no-store").JSON[struct {
		Key string `json:"publicKey"`
	}]()
	if len(record.Key) < 26 {
		t.Fatal("missing publication key")
	}
	return record.Key
}

func TestOnlyManagersCanPublishAndPublicKeysNeverEnterReplay(t *testing.T) {
	owner := tests.New(t)
	signIn(t, owner, "Athena")
	team := createTeam(t, owner, "Olympus")
	admin, _ := join(t, owner, team, "Hector", "admin")
	peer, _ := join(t, owner, team, "Artemis", "member")
	public := owner.NewBrowser()
	view := createBoard(t, owner, "blank")
	path := "/api/boards/" + view.Board.ID
	on := payload{"type": "board.publish", "enabled": true}
	off := payload{"type": "board.publish", "enabled": false}
	owner.GetJSON(path + "/sharing").AssertOK().AssertJSON(payload{"publicKey": nil})
	peer.GetJSON(path + "/sharing").AssertForbidden()
	peer.PostJSON(path, on).AssertForbidden()
	owner.PostJSON(path, payload{"type": "board.publish"}).AssertStatus(400)
	owner.PostJSON(path, payload{"type": "board.publish", "enabled": nil}).AssertStatus(400)
	public.GetJSON("/api/public/" + view.Board.ID).AssertNotFound()
	result := admin.PostJSON(path, on).AssertOK().AssertJSON(payload{"board": payload{"published": true, "revision": 1}})
	key := publicationKey(t, owner, path)
	result.AssertDontSee(key)
	owner.GetJSON("/api/boards").AssertOK().AssertDontSee(key)
	peer.GetJSON(path).AssertOK().AssertDontSee(key).AssertJSON(payload{"access": payload{"can": payload{"manageSharing": false}}})
	admin.PostJSON(path, on).AssertOK()
	if publicationKey(t, admin, path) != key {
		t.Fatal("retry rotated the link")
	}
	public.GetJSON("/api/public/" + key).AssertOK().AssertJSON(payload{"lists": []any{}, "cards": []any{}})
	owner.PostJSON(path, off).AssertOK()
	public.GetJSON("/api/public/" + key).AssertNotFound()
	owner.GetJSON("/api/public/" + key).AssertNotFound()
	owner.PostJSON(path, on).AssertOK()
	next := publicationKey(t, owner, path)
	if next == key {
		t.Fatal("revoked link reused")
	}
	public.GetJSON("/api/public/" + key).AssertNotFound()
	public.GetJSON("/api/public/" + next).AssertOK()
	leaked, err := db.SelectOne[int](owner.Context(), "SELECT count(*) FROM board_events WHERE instr(payload,?)>0 OR instr(payload,?)>0", key, next)
	if err != nil || leaked != 0 {
		t.Fatalf("public keys in replay %d, %v", leaked, err)
	}
	owner.PostJSON(path, payload{"type": "board.delete"}).AssertOK()
	public.GetJSON("/api/public/" + next).AssertNotFound()
}

func TestPublishedDataOmitsWorkspaceIdentifiersAndPermissions(t *testing.T) {
	owner := tests.New(t)
	account := signIn(t, owner, "Athena")
	team := createTeam(t, owner, "Olympus")
	public := owner.NewBrowser()
	view := createBoard(t, owner, "kanban")
	path := "/api/boards/" + view.Board.ID
	card := addCard(t, owner, view, "Release")
	other := addCard(t, owner, createBoard(t, owner, "kanban"), "Secret")
	doc := document(paragraph(text("Hello "), mention(team.MemberID, "Athena")))
	owner.PostJSON(path, patch(card, payload{"description": doc, "assigneeId": team.MemberID})).AssertOK()
	owner.PostJSON(path, payload{"type": "comment.create", "cardId": card.ID, "body": doc}).AssertOK()
	owner.PostJSON(path, payload{"type": "board.publish", "enabled": true}).AssertOK()
	key := publicationKey(t, owner, path)
	link := "/api/public/" + key
	for _, address := range []string{link, discussion(link, card.ID)} {
		response := public.GetJSON(address).AssertOK().AssertHeader("Cache-Control", "private, no-store").AssertHeader("X-Robots-Tag", "noindex, nofollow")
		response.AssertSee("@Athena")
		for _, value := range []string{account.ID, account.Email, team.ID, team.MemberID, view.Board.ID, other.ID, key, "memberId", "assigneeId", "organizationId", "reactions", `"can"`, `"access"`} {
			response.AssertDontSee(value)
		}
	}
	public.GetJSON(discussion(link, other.ID)).AssertNotFound()
	public.GetJSON(path).AssertUnauthorized()
	owner.GetJSON(path).AssertOK().AssertSee(team.MemberID)
	owner.PostJSON(path, payload{"type": "board.publish", "enabled": false}).AssertOK()
	public.GetJSON(discussion(link, card.ID)).AssertNotFound()
}
