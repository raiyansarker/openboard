package routes

import (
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
}
