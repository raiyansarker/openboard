package policies_test

import (
	"testing"
	"time"

	"app/models"
	"app/policies"
	"go.laravel.com/auth"
)

func membership(role models.Role) models.Membership {
	return models.Membership{ID: "me", UserID: "alice", OrganizationID: "team", Role: role}
}

func TestMembershipPoliciesBindEachActorToTheAccountAndOrganization(t *testing.T) {
	owner := membership(models.Owner)
	alice := &models.User{ID: "alice"}
	other := models.Membership{ID: "other", UserID: "bob", OrganizationID: "team", Role: models.Admin}
	for _, tc := range []struct {
		label   string
		subject *models.User
		ability auth.Ability[models.User]
		allowed bool
	}{
		{"signed out", nil, policies.UpdateOrganization(owner), false},
		{"another user", &models.User{ID: "eve"}, policies.UpdateOrganization(owner), false},
		{"unknown role", alice, policies.ViewOrganization(membership("founder")), false},
		{"empty membership", alice, policies.ViewOrganization(models.Membership{}), false},
		{"last owner", alice, policies.LeaveOrganization(owner, 1), false},
		{"second owner", alice, policies.LeaveOrganization(owner, 2), true},
		{"own role", alice, policies.UpdateMember(owner, owner, models.Admin), false},
		{"remove self", alice, policies.RemoveMember(owner, owner), false},
		{"invalid role", alice, policies.UpdateMember(owner, other, "manager"), false},
		{"unverified inviter", alice, policies.InviteMember(owner, models.Member), false},
		{"owner can promote", alice, policies.UpdateMember(owner, other, models.Owner), true},
		{"admin cannot promote to owner", alice, policies.UpdateMember(membership(models.Admin), other, models.Owner), false},
		{"admin can manage peers", alice, policies.RemoveMember(membership(models.Admin), other), true},
		{"members cannot manage peers", alice, policies.UpdateMember(membership(models.Member), other, models.Member), false},
	} {
		t.Run(tc.label, func(t *testing.T) {
			ok, err := auth.Allows(t.Context(), tc.subject, tc.ability)
			if err != nil || ok != tc.allowed {
				t.Fatalf("got allowed=%v err=%v", ok, err)
			}
		})
	}
	other.OrganizationID = "elsewhere"
	if err := auth.AuthorizeFor(t.Context(), alice, policies.RemoveMember(owner, other)); err == nil {
		t.Fatal("owner of one organization authorized for a different one")
	}
}

func TestInvitationPoliciesExcludeOwnersAndUnrecognizedRoles(t *testing.T) {
	now := time.Now()
	alice := &models.User{ID: "alice", EmailVerifiedAt: &now}
	for _, role := range []models.Role{models.Member, models.Admin, models.Owner, "unknown"} {
		actor := membership(role)
		for _, requested := range []models.Role{models.Member, models.Admin, models.Owner, "unknown"} {
			expected := (role == models.Owner || role == models.Admin) && (requested == models.Member || requested == models.Admin)
			ok, err := auth.Allows(t.Context(), alice, policies.InviteMember(actor, requested))
			if err != nil || ok != expected {
				t.Fatalf("actor=%s invited=%s allowed=%v err=%v", role, requested, ok, err)
			}
		}
	}
}
