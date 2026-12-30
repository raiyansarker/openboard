package policies_test

import (
	"testing"
	"time"

	"app/models"
	"app/policies"
	"go.laravel.com/auth"
)

func TestGuestEditorsHaveOnlyFieldScopedBoardAccess(t *testing.T) {
	current := time.Now()
	user := &models.User{ID: "alex", Email: "a@example.org", EmailVerifiedAt: &current}
	grant := models.BoardGuest{ID: "grant", BoardID: "one", Email: user.Email, Role: models.Editor, UserID: &user.ID}
	for _, test := range []struct {
		action  string
		fields  []string
		allowed bool
	}{
		{"list.create", nil, true},
		{"list.update", nil, true},
		{"card.move", nil, true},
		{"card.create", []string{"labels", "cover", "dueDate"}, true},
		{"card.create", []string{"assigneeId"}, false},
		{"card.update", []string{"title", "completed", "checklist", "dueDate"}, true},
		{"card.update", []string{"title", "description"}, false},
		{"card.update", []string{"assigneeId"}, false},
		{"card.update", []string{"cover"}, false},
		{"card.delete", nil, false},
		{"board.delete", nil, false},
		{"board.publish", nil, false},
		{"comment.create", nil, false},
		{"unknown", nil, false},
	} {
		for _, role := range []models.GuestRole{models.Editor, models.Viewer, "owner"} {
			grant.Role = role
			ok, err := auth.Allows(t.Context(), user, policies.EditGuestBoard(grant, "one", test.action, test.fields))
			if err != nil || ok != (role == models.Editor && test.allowed) {
				t.Errorf("%s %s %+v allowed=%v, err=%v", role, test.action, test.fields, ok, err)
			}
		}
	}
	grant.Role = models.Editor
	if err := auth.AuthorizeFor(t.Context(), user, policies.ViewGuestBoard(grant, "two")); err == nil {
		t.Error("grant used on another board")
	}
	for _, account := range []*models.User{
		nil, {ID: "other", Email: user.Email, EmailVerifiedAt: &current}, {ID: user.ID, Email: user.Email}, {ID: user.ID, Email: "b@example.org", EmailVerifiedAt: &current},
	} {
		if err := auth.AuthorizeFor(t.Context(), account, policies.ViewGuestBoard(grant, "one")); err == nil {
			t.Error("wrong or unverified account accessed a board")
		}
	}
}
