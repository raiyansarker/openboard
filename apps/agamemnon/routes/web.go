package routes

import (
	"go.laravel.com/auth"
	"go.laravel.com/config"
	"go.laravel.com/routing"
	"go.laravel.com/web"
)

func Web(route *routing.Router, cfg *config.Config) {
	route.Get("/api/csrf-cookie", func(*web.Request) *web.Response { return web.NoContent() })
	route.Post("/api/login", login)
	route.Post("/api/logout", func(r *web.Request) *web.Response {
		if err := auth.LogoutCurrentDevice(r); err != nil {
			return web.Fail(err)
		}
		return web.NoContent()
	}).Middleware(auth.Authenticate{})
}

func login(r *web.Request) *web.Response {
	type credentials struct {
		Email    string `json:"email"`
		Password string `json:"password"`
	}
	input, err := r.Bind[credentials]()
	if err != nil {
		return web.Fail(err)
	}
	if err := auth.Attempt(r, input.Email, input.Password, false); err != nil {
		return web.Fail(err)
	}
	return web.NoContent()
}
