package identity

import (
	"net/http"
	"strings"

	"app/services"

	"go.laravel.com/web"
)

// Origin refuses a state-changing request that a browser reports as coming
// from somewhere else. The session cookie travels with every request the
// browser makes, so a page on another site could otherwise post a board
// command with the visitor's session. A CSRF token alone does not cover this:
// the token is readable from any page that can reach the cookie jar, and a
// client that never loads a page has no token at all.
//
// A request with no Origin header is not a browser form post (curl, another
// server, a test client) and is left alone, which is also how the CSRF guard
// reads it. That keeps a same-origin deployment, a separate dev server and a
// native client all working without a list of exceptions.
type Origin struct{}

func (Origin) Handle(r *web.Request, next web.Next) *web.Response {
	switch r.Method {
	case http.MethodGet, http.MethodHead, http.MethodOptions:
		return next(r)
	}
	sent := strings.TrimRight(strings.TrimSpace(r.Header.Get("Origin")), "/")
	if sent == "" || permits(r, sent) {
		return next(r)
	}
	return web.Abortf(403, "Unexpected origin.")
}

// permits allows the app's own origin, which is the scheme and host this
// request arrived on, and the configured frontend when it lives elsewhere.
func permits(r *web.Request, origin string) bool {
	if frontend := services.From(r); frontend != nil && frontend.Frontend != "" &&
		strings.EqualFold(origin, frontend.Frontend) {
		return true
	}
	scheme := "http"
	if r.TLS != nil || strings.EqualFold(r.Header.Get("X-Forwarded-Proto"), "https") {
		scheme = "https"
	}
	return strings.EqualFold(origin, scheme+"://"+r.Host)
}
