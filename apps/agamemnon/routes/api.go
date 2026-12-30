package routes

import (
	"app/handlers/boards"
	"app/handlers/identity"
	"app/handlers/organizations"
	laravel "go.laravel.com"
	"go.laravel.com/auth"
	"go.laravel.com/config"
	"go.laravel.com/routing"
	"go.laravel.com/web"
)

func API(route *routing.Router, cfg *config.Config) {
	route.Get("/version", version)
	signed := route.Middleware(private{}, auth.Authenticate{})
	signed.Get("/session", identity.Show)
	signed.Get("/organizations", organizations.Index)
	signed.Post("/organizations", organizations.Store)
	signed.Post("/organizations/{organization}/activate", organizations.Switch)
	signed.Patch("/organizations/{organization}", organizations.Rename)
	signed.Get("/boards", boards.Index)
	signed.Post("/boards", boards.Store)
	signed.Get("/boards/{board}", boards.Show)
	signed.Get("/boards/{board}/live", boards.Live)
	signed.Post("/boards/{board}", boards.Update)
}

func version(*web.Request) *web.Response {
	return web.JSON(map[string]string{"laravel": laravel.Version})
}

// Keep personal data, role decisions and sign-in redirects out of shared caches.
type private struct{}

func (private) Handle(r *web.Request, next web.Next) *web.Response {
	return next(r).WithHeader("Cache-Control", "private, no-store")
}
