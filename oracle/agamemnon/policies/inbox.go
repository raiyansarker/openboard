package policies

import (
	"app/models"
	"context"
	"go.laravel.com/auth"
	"net/http"
)

// The client supplies a guard against switches in another tab. It can never
// select anyone else's inbox, even if the caller owns the organization.
func ViewInbox(viewer models.Membership, member string) auth.Ability[models.User] {
	return func(ctx context.Context, user *models.User) error {
		if err := ViewOrganization(viewer)(ctx, user); err != nil {
			return err
		}
		if viewer.ID != member {
			return &auth.Denial{Status: http.StatusConflict, Message: "The active membership changed. Refresh to see your inbox."}
		}
		return nil
	}
}
