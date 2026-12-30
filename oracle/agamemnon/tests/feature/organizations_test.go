package feature_test

import (
	"strings"
	"testing"

	"app/handlers/organizations"
	"app/models"
	"app/tests"
	"go.laravel.com/db"
	"go.laravel.com/laraveltest"
	"go.laravel.com/routing"
	"go.laravel.com/str"
)

type payload = map[string]any

func activeTeam(t *testing.T, client *laraveltest.Client) organizations.Organization {
	t.Helper()
	teams := client.GetJSON("/api/organizations").AssertOK().JSON[[]organizations.Organization]()
	var active []organizations.Organization
	for _, team := range teams {
		if team.Active {
			active = append(active, team)
		}
	}
	if len(active) != 1 {
		t.Fatalf("expected exactly one selected organization, got %+v", teams)
	}
	return active[0]
}

func createTeam(t *testing.T, client *laraveltest.Client, name string) organizations.Organization {
	t.Helper()
	client.PostJSON("/api/organizations", payload{"name": name}).AssertNoContent()
	team := activeTeam(t, client)
	if !routing.ULID(team.ID) || !routing.ULID(team.MemberID) || team.Role != models.Owner || team.Name != strings.TrimSpace(name) {
		t.Fatalf("wrong new organization %+v", team)
	}
	return team
}

func TestTheActiveOrganizationBelongsToOneSession(t *testing.T) {
	first := tests.New(t)
	signIn(t, first, "Atlas")
	first.PostJSON("/api/organizations", payload{"name": "   "}).AssertStatus(400)
	first.PostJSON("/api/organizations", payload{"name": strings.Repeat("x", 101)}).AssertStatus(400)
	a := createTeam(t, first, "  Delphi  ")
	second := first.NewBrowser()
	signIn(t, second, "Atlas")
	b := createTeam(t, second, "Troy")
	if activeTeam(t, first).ID != a.ID {
		t.Fatal("another device changed this session")
	}
	first.PostJSON("/api/organizations/"+strings.ToUpper(b.ID)+"/activate", payload{}).AssertNoContent()
	if activeTeam(t, first).ID != b.ID {
		t.Fatal("organization switch did not persist")
	}
	first.PatchJSON("/api/organizations/"+b.ID, payload{"name": "Mycenae"}).AssertNoContent()
	if activeTeam(t, second).Name != "Mycenae" {
		t.Fatal("rename is not visible on the other device")
	}
	first.PostJSON("/api/organizations/"+str.ULID()+"/activate", payload{}).AssertNotFound()
	if activeTeam(t, first).ID != b.ID {
		t.Fatal("a failed switch cleared the current organization")
	}
}

func TestOrganizationAccessIsScopedAndLastOwnerCannotLeave(t *testing.T) {
	owner := tests.New(t)
	signIn(t, owner, "Athena")
	team := createTeam(t, owner, "Olympus")
	outsider := owner.NewBrowser()
	signIn(t, outsider, "Hermes")
	target := createTeam(t, outsider, "Arcadia")
	path := "/api/organizations/" + team.ID
	outsider.GetJSON(path + "/members").AssertNotFound()
	outsider.GetJSON(path + "/invitations").AssertNotFound()
	outsider.PatchJSON(path, payload{"name": "Changed"}).AssertNotFound()
	outsider.PostJSON(path+"/activate", payload{}).AssertNotFound()
	outsider.PostJSON(path+"/leave", payload{}).AssertNotFound()
	owner.DeleteJSON(path + "/members/" + target.MemberID).AssertNotFound()
	owner.PatchJSON(path+"/members/"+team.MemberID, payload{"role": "member"}).AssertForbidden()
	owner.DeleteJSON(path + "/members/" + team.MemberID).AssertForbidden()
	owner.PostJSON(path+"/leave", payload{}).AssertStatus(409)
	for _, sql := range []string{"DELETE FROM memberships WHERE id=?", "UPDATE memberships SET role='member' WHERE id=?"} {
		if _, err := db.Exec(owner.Context(), sql, team.MemberID); err == nil || !strings.Contains(err.Error(), "must keep an owner") {
			t.Fatalf("expected owner protection, got %v", err)
		}
	}
	owner.AssertDatabaseHas("memberships", db.Values{"id": team.MemberID, "role": "owner"}).AssertDatabaseCount("memberships", 2)
}
