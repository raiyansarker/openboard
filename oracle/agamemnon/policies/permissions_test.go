package policies_test

import (
	"testing"

	"app/models"
	"app/policies"
)

// The write endpoint accepts these commands. Comment removal is absent because
// it is decided by the comment's author rather than by a role.
var boardCommands = map[policies.Permission]models.Role{
	policies.BoardRename:          models.Member,
	policies.BoardDesign:          models.Member,
	policies.BoardAssign:          models.Member,
	policies.BoardCover:           models.Member,
	policies.BoardCoverRemove:     models.Member,
	policies.BoardPublish:         models.Admin,
	policies.BoardDelete:          models.Admin,
	policies.ListCreate:           models.Member,
	policies.ListUpdate:           models.Member,
	policies.ListMove:             models.Member,
	policies.ListDelete:           models.Admin,
	policies.CardCreate:           models.Member,
	policies.CardUpdate:           models.Member,
	policies.CardMove:             models.Member,
	policies.CardDelete:           models.Member,
	policies.ListArchiveCompleted: models.Member,
	policies.CardArchive:          models.Member,
	policies.CardRestore:          models.Member,
	policies.CardsUndoArchive:     models.Member,
	policies.CardsRestoreAll:      models.Member,
	policies.CommentCreate:        models.Member,
	policies.CommentReact:         models.Member,
}

// Organization actions keep the names the client already uses.
var organizationActions = map[policies.Permission]models.Role{
	policies.OrganizationUpdate:   models.Admin,
	policies.MemberUpdate:         models.Admin,
	policies.MemberDelete:         models.Admin,
	policies.MemberGrantOwnership: models.Owner,
	policies.InvitationView:       models.Admin,
	policies.InvitationCreate:     models.Admin,
	policies.InvitationCancel:     models.Admin,
}

func TestEveryActionHasTheGrantItAdvertises(t *testing.T) {
	want := make(map[policies.Permission]models.Role, len(boardCommands)+len(organizationActions))
	for permission, least := range organizationActions {
		want := map[models.Role]bool{
			models.Member: least == models.Member,
			models.Admin:  least == models.Member || least == models.Admin,
			models.Owner:  true,
		}
		for role, allowed := range want {
			if got := policies.Can(role, permission); got != allowed {
				t.Errorf("%s for %s: wanted %v, got %v", permission, role, allowed, got)
			}
		}
	}
	for permission, least := range boardCommands {
		want[permission] = least
	}
	for permission, least := range organizationActions {
		want[permission] = least
	}
	granted := policies.Granted()
	if len(granted) != len(want) {
		t.Fatalf("table holds %d permissions, %d are declared", len(granted), len(want))
	}
	for permission, least := range want {
		if got, ok := granted[permission]; !ok || got != least {
			t.Errorf("%s wants %q, the table says %q (present %v)", permission, least, got, ok)
		}
	}
}

func TestGrantsRankRolesConsistently(t *testing.T) {
	for permission, least := range organizationActions {
		want := map[models.Role]bool{
			models.Member: least == models.Member,
			models.Admin:  least == models.Member || least == models.Admin,
			models.Owner:  true,
		}
		for role, allowed := range want {
			if got := policies.Can(role, permission); got != allowed {
				t.Errorf("%s for %s: wanted %v, got %v", permission, role, allowed, got)
			}
		}
	}
	for permission, least := range boardCommands {
		want := map[models.Role]bool{
			models.Member: least == models.Member,
			models.Admin:  least == models.Member || least == models.Admin,
			models.Owner:  true,
		}
		for role, allowed := range want {
			if got := policies.Can(role, permission); got != allowed {
				t.Errorf("%s for %s: wanted %v, got %v", permission, role, allowed, got)
			}
		}
	}
}

func TestUnknownRolesAndPermissionsAreDenied(t *testing.T) {
	for _, role := range []models.Role{"", "unknown", "superuser"} {
		for _, permission := range []policies.Permission{policies.BoardRename, policies.BoardDelete} {
			if policies.Can(role, permission) {
				t.Errorf("%q was granted %s", role, permission)
			}
		}
	}
	// Comment removal is author-scoped, so it must never be granted by role.
	for _, role := range []models.Role{models.Member, models.Admin, models.Owner} {
		if policies.Can(role, "comment.delete") {
			t.Errorf("%s was granted author-scoped comment removal", role)
		}
	}
}

func TestGrantedReturnsACopy(t *testing.T) {
	policies.Granted()[policies.BoardDelete] = models.Member
	if policies.Can(models.Member, policies.BoardDelete) {
		t.Fatal("mutating the returned map changed the grant table")
	}
}
