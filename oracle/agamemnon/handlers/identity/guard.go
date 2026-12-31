package identity

import (
	"strings"

	"app/models"

	"go.laravel.com/auth"
	"go.laravel.com/web"
)

// Signed is the verified address a session was opened with. The provider can
// report a different one on a later sign-in, and invitations follow the address
// on the account, so a session opened with an older address must not inherit
// them. It used to be enforced by deleting the user's session rows; a session
// now lives in the browser, so the check travels with it instead.
const Signed = "identity"

// Guard signs out a session whose address no longer matches the account. It
// runs after the session guard, which has already loaded the user.
type Guard struct{}

func (Guard) Handle(r *web.Request, next web.Next) *web.Response {
	user := models.CurrentUser(r)
	if user == nil {
		return next(r)
	}
	seen, ok := r.Session().Get(Signed).(string)
	if !ok {
		// A session opened before this check existed adopts the address it finds
		// rather than signing everyone out once on deployment.
		r.Session().Put(Signed, user.Email)
		return next(r)
	}
	if strings.EqualFold(seen, user.Email) {
		return next(r)
	}
	if err := auth.LogoutCurrentDevice(r); err != nil {
		return web.Fail(err)
	}
	return web.Abortf(401, "Your email address changed. Sign in again.")
}
