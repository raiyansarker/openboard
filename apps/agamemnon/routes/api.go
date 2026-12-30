package routes

import (
	"app/handlers/boards"
	"app/handlers/identity"
	laravel "go.laravel.com"
	"go.laravel.com/auth"
	"go.laravel.com/config"
	"go.laravel.com/routing"
	"go.laravel.com/web"
)

func API(route *routing.Router, cfg *config.Config) {
	route.Get("/version", version)
	signed := route.Middleware(auth.Authenticate{})
	signed.Get("/session", identity.Show)
	signed.Get("/boards", boards.Index)
	signed.Post("/boards", boards.Store)
	signed.Get("/boards/{board}", boards.Show)
	signed.Get("/boards/{board}/live", boards.Live)
	signed.Post("/boards/{board}", boards.Update)
}

func version(*web.Request) *web.Response {
	return web.JSON(map[string]string{"laravel": laravel.Version})
}
