package identity

import (
	"strings"

	"app/models"

	"go.laravel.com/auth"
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
	}
	data, err := r.JSON[credentials]()
	if err != nil {
		return web.Fail(err)
	}
	email := strings.ToLower(strings.TrimSpace(data.Email))
	if email == "" || !strings.HasSuffix(email, "@example.com") {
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
	return web.NoContent()
}
