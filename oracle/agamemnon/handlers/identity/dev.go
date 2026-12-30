package identity

import (
	"os"
	"strings"

	"app/models"
	"app/workspace"

	"go.laravel.com/auth"
	"go.laravel.com/config"
	"go.laravel.com/db"
	"go.laravel.com/web"
)

// DevSession signs a seeded account in without a provider. The UI suite acts as
// twenty people at once and cannot complete an OAuth round trip for each, so the
// route it uses is registered only outside production — see routes.Web, which
// does not register it at all when APP_ENV is production.
func DevSession(r *web.Request) *web.Response {
	type credentials struct {
		Email string `json:"email"`
		// Organization is the handle of the team the session starts on. The
		// fixtures act inside known teams, and without a selection the server
		// picks the earliest membership, which is arbitrary when they were
		// granted in one transaction.
		Organization string `json:"organization"`
	}
	data, err := r.JSON[credentials]()
	if err != nil {
		return web.Fail(err)
	}
	email := strings.ToLower(strings.TrimSpace(data.Email))
	// The route is only registered outside production, where it exists for the
	// UI suite's fixture accounts. A local check against the real database can
	// opt in with DEV_SESSION_ANY=1 so a tool can act as the developer.
	any := os.Getenv("DEV_SESSION_ANY") == "1" && config.From(r).App.Env != config.Production
	if email == "" || (!any && !strings.HasSuffix(email, "@example.com")) {
		return web.Abortf(400, "Only a seeded account can sign in this way.")
	}
	// An unverified fixture signs in too: the app, not the harness, is what
	// decides an unverified address cannot accept an invitation or a board.
	user, err := db.SelectOne[models.User](r, `SELECT * FROM users WHERE lower(email)=?`, email)
	if db.IsNotFound(err) {
		return web.Abort(401)
	}
	if err != nil {
		return web.Fail(err)
	}
	if err := auth.Login(r, &user, false); err != nil {
		return web.Fail(err)
	}
	if organization := strings.ToLower(strings.TrimSpace(data.Organization)); organization != "" {
		member, err := db.SelectOne[string](r, `SELECT m.id FROM memberships m
            JOIN organizations o ON o.id=m.organization_id
            WHERE m.user_id=? AND o.slug=?`, user.ID, organization)
		if db.IsNotFound(err) {
			return web.Abortf(400, "That account is not a member of that team.")
		}
		if err != nil {
			return web.Fail(err)
		}
		r.Session().Put(workspace.Chosen, member)
	}
	return web.NoContent()
}
