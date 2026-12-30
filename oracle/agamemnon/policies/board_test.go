package policies_test

import (
	"strings"
	"testing"

	"app/models"
	"app/policies"
	"go.laravel.com/auth"
)

func TestBoardPolicyGrantsAreExplicitAndOrganizationBound(t *testing.T) {
	alice := &models.User{ID: "alice"}
	for _, test := range []struct {
		commands             string
		member, admin, owner bool
	}{
		{"board.rename board.design board.assign board.cover board.cover.remove list.create list.update list.move card.create card.update card.move card.delete comment.create comment.react", true, true, true},
		{"list.delete board.delete board.publish", false, true, true},
		{"invalid board.allowAnything card.editAll comment.delete", false, false, false},
	} {
		for _, action := range strings.Fields(test.commands) {
			for role, want := range map[models.Role]bool{
				models.Member: test.member, models.Admin: test.admin, models.Owner: test.owner, "unknown": false,
			} {
				actor := membership(role)
				allowed, err := auth.Allows(t.Context(), alice, policies.ChangeBoard(actor, "team", action))
				if err != nil || allowed != want {
					t.Errorf("%s %s got allowed=%v err=%v", role, action, allowed, err)
				}
				if err := auth.AuthorizeFor(t.Context(), alice, policies.ChangeBoard(actor, "another", action)); err == nil {
					t.Errorf("%s permitted %s in another organization", role, action)
				}
			}
		}
	}
}
