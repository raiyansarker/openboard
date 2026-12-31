package feature_test

import (
	"strings"
	"testing"
	"time"

	"app/handlers/organizations"
	"app/models"
	"app/tests"
	"go.laravel.com/db"
	"go.laravel.com/laraveltest"
	"go.laravel.com/routing"
)

type offer struct {
	ID               string      `json:"id"`
	Email            string      `json:"email"`
	Role             models.Role `json:"role"`
	OrganizationName string      `json:"organizationName"`
	ExpiresAt        time.Time   `json:"expiresAt"`
}

func invite(t *testing.T, issuer *laraveltest.Client, team organizations.Organization, email string, role models.Role) string {
	t.Helper()
	path := "/api/organizations/" + team.ID + "/invitations"
	// Inviting answers with the invitation itself, so a manager can copy the link.
	issuer.PostJSON(path, payload{"email": strings.ToUpper(email), "role": role}).
		AssertOK().AssertJSON(payload{"email": email, "role": role})
	offers := issuer.GetJSON(path).AssertOK().JSON[[]offer]()
	for _, item := range offers {
		if item.Email == email && item.Role == role && item.OrganizationName == team.Name && routing.ULID(item.ID) && item.ExpiresAt.After(issuer.Now()) {
			return item.ID
		}
	}
	t.Fatalf("invitation missing from manager list %+v", offers)
	return ""
}

func join(t *testing.T, owner *laraveltest.Client, team organizations.Organization, name string, role models.Role) (*laraveltest.Client, organizations.Organization) {
	t.Helper()
	client := owner.NewBrowser()
	user := signIn(t, client, name)
	inviteID := invite(t, owner, team, user.Email, role)
	client.PostJSON("/api/invitations/"+inviteID+"/accept", payload{}).AssertNoContent()
	member := activeTeam(t, client)
	if member.ID != team.ID || member.Role != role || member.MemberID == team.MemberID {
		t.Fatalf("wrong membership %+v", member)
	}
	return client, member
}

func TestInvitationRequiresTheRecipientAndCanOnlyBeConsumedOnce(t *testing.T) {
	owner := tests.New(t)
	signIn(t, owner, "Athena")
	team := createTeam(t, owner, "Olympus")
	path := "/api/organizations/" + team.ID + "/invitations"
	recipient := owner.NewBrowser()
	user := signIn(t, recipient, "Hermes")
	// Ownership is granted from the roster, never by invitation, so the answer is
	// a refusal rather than a body the form could correct.
	owner.PostJSON(path, payload{"email": user.Email, "role": "owner"}).AssertForbidden()
	owner.PostJSON(path, payload{"email": "bad-address", "role": "member"}).AssertStatus(422)
	id := invite(t, owner, team, user.Email, models.Member)
	owner.PostJSON(path, payload{"email": user.Email, "role": "admin"}).AssertStatus(409)
	link := "/api/invitations/" + id
	owner.PostJSON(link+"/accept", payload{}).AssertNotFound()
	owner.PostJSON(link+"/decline", payload{}).AssertNotFound()
	offers := recipient.GetJSON("/api/invitations").AssertOK().JSON[[]offer]()
	if len(offers) != 1 || offers[0].ID != id {
		t.Fatalf("unexpected inbox %+v", offers)
	}
	recipient.PostJSON(link+"/accept", payload{}).AssertNoContent()
	recipient.PostJSON(link+"/accept", payload{}).AssertNotFound()
	member := activeTeam(t, recipient)
	if member.ID != team.ID || member.Role != models.Member {
		t.Fatalf("wrong accepted membership %+v", member)
	}
	recipient.GetJSON(path).AssertForbidden()
	recipient.PostJSON(path, payload{"email": "other@example.org", "role": "admin"}).AssertForbidden()
	owner.PostJSON(path, payload{"email": user.Email, "role": "admin"}).AssertStatus(409)
	owner.AssertDatabaseCount("invitations", 0).AssertDatabaseCount("memberships", 2)
}

func TestRevokedDeclinedAndExpiredOffersCannotGrantAccess(t *testing.T) {
	owner := tests.New(t)
	owner.FreezeSecond()
	signIn(t, owner, "Athena")
	team := createTeam(t, owner, "Olympus")
	guest := owner.NewBrowser()
	user := signIn(t, guest, "Hector")
	revoked := invite(t, owner, team, user.Email, models.Member)
	owner.DeleteJSON("/api/organizations/" + team.ID + "/invitations/" + revoked).AssertNoContent()
	guest.PostJSON("/api/invitations/"+revoked+"/accept", payload{}).AssertNotFound()
	declined := invite(t, owner, team, user.Email, models.Admin)
	guest.PostJSON("/api/invitations/"+declined+"/decline", payload{}).AssertNoContent()
	guest.PostJSON("/api/invitations/"+declined+"/accept", payload{}).AssertNotFound()
	expired := invite(t, owner, team, user.Email, models.Member)
	owner.Travel(48 * time.Hour)
	signIn(t, guest, "Hector")
	guest.PostJSON("/api/invitations/"+expired+"/accept", payload{}).AssertNotFound()
	if len(guest.GetJSON("/api/invitations").AssertOK().JSON[[]offer]()) != 0 {
		t.Fatal("expired invitation still visible")
	}
	signIn(t, owner, "Athena")
	fresh := invite(t, owner, team, user.Email, models.Member)
	if expired == fresh {
		t.Fatal("reissued invitation reused the old link")
	}
	owner.AssertDatabaseCount("memberships", 1).AssertDatabaseCount("invitations", 1)
}

func TestManagersCannotEscalateAndLosingAccessRevokesOffers(t *testing.T) {
	owner := tests.New(t)
	signIn(t, owner, "Athena")
	team := createTeam(t, owner, "Olympus")
	admin, manager := join(t, owner, team, "Hera", models.Admin)
	member, person := join(t, owner, team, "Hermes", models.Member)
	path := "/api/organizations/" + team.ID
	people := path + "/members/"
	admin.PatchJSON(people+person.MemberID, payload{"role": "owner"}).AssertForbidden()
	admin.DeleteJSON(people + team.MemberID).AssertForbidden()
	member.PatchJSON(path, payload{"name": "Not allowed"}).AssertForbidden()
	id := invite(t, admin, team, "patroclus@example.org", models.Member)
	owner.PatchJSON(people+manager.MemberID, payload{"role": "member"}).AssertNoContent()
	owner.AssertDatabaseMissing("invitations", db.Values{"id": id})
	admin.GetJSON(path + "/invitations").AssertForbidden()
	owner.DeleteJSON(people + manager.MemberID).AssertNoContent()
	admin.GetJSON(path + "/members").AssertNotFound()
	owner.PatchJSON(people+person.MemberID, payload{"role": "owner"}).AssertNoContent()
	owner.PostJSON(path+"/leave", payload{}).AssertNoContent()
	member.PostJSON(path+"/leave", payload{}).AssertStatus(409)
	owner.AssertDatabaseCount("memberships", 1)
}
