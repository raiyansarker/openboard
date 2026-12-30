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
	route.Get("/api/auth/{provider}/callback", identity.Callback)
	route.Post("/api/logout", identity.Logout).Middleware(auth.Authenticate{})
}
