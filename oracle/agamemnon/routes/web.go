package routes

import (
	"os"
	"strings"

	"app/handlers/identity"
	"go.laravel.com/auth"
	"go.laravel.com/config"
	"go.laravel.com/routing"
	"go.laravel.com/web"
)

func Web(route *routing.Router, cfg *config.Config) {
	route = route.Middleware(private{})
	route.Get("/api/csrf-cookie", func(*web.Request) *web.Response { return web.NoContent() })
	route.Get("/api/auth/providers", identity.Providers)
	route.Get("/api/auth/{provider}/redirect", identity.Redirect)
	// Keep the callback paths already registered by the original app.
	for _, provider := range []string{"google", "github"} {
		route.Get("/api/auth/callback/"+provider, func(r *web.Request) *web.Response {
			r.SetPathValue("provider", provider)
			return identity.Callback(r)
		})
	}
	route.Get("/api/auth/{provider}/callback", identity.Callback)
	route.Post("/api/logout", identity.Logout).Middleware(auth.Authenticate{})
	// The UI suite signs many people in at once and cannot run an OAuth round
	// trip for each of them. The route does not exist in production.
	if cfg.App.Env != config.Production {
		route.Post("/api/dev/session", identity.DevSession)
	}

	// The built client is a single-page app whose own router owns every path
	// below the root, so a deep link such as /b/{id} is not a server route.
	// Static files are served before a fallback runs, leaving this for the
	// client's paths; the API namespaces keep answering their own 404s.
	route.Fallback(func(r *web.Request) *web.Response {
		for _, prefix := range []string{"/api", "/mcp", "/.well-known", "/up"} {
			if r.URL.Path == prefix || strings.HasPrefix(r.URL.Path, prefix+"/") {
				return web.Text("Not found.").WithStatus(404)
			}
		}
		shell := cfg.App.PublicPath("_shell.html")
		if _, err := os.Stat(shell); err != nil {
			return web.Text("Not found.").WithStatus(404)
		}

		return web.File(shell)
	})
}
