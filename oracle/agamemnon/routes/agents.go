package routes

import (
	"app/handlers/agents"
	"go.laravel.com/config"
	"go.laravel.com/middleware"
	"go.laravel.com/routing"
)

// No browser session on discovery, token exchange or tool calls.
// Consent and grant management stay on the signed, CSRF-protected API.
func Agents(route *routing.Router, _ *config.Config) {
	r := route.Middleware(private{})
	r.Get("/.well-known/oauth-protected-resource/mcp", agents.Resource)
	r.Get("/.well-known/oauth-protected-resource", agents.Resource)
	r.Get("/.well-known/oauth-authorization-server", agents.Metadata)
	r.Post("/oauth/register", agents.Register).Middleware(middleware.ThrottlePerMinute(15))
	r.Post("/oauth/token", agents.Token).Middleware(middleware.ThrottlePerMinute(120))
	r.Post("/mcp", agents.Call).Middleware(middleware.ThrottlePerMinute(300))
	r.Get("/mcp", agents.Stream)
	r.Delete("/mcp", agents.Call).Middleware(middleware.ThrottlePerMinute(300))
}
