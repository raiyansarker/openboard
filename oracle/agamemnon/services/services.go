package services

import (
	"context"
	"net/url"
	"strings"

	"app/live"
	"app/mailer"

	laravel "go.laravel.com"
	"go.laravel.com/config"
)

type Services struct {
	Live *live.Hub
	Mail *mailer.Mail
	// Frontend is the origin the browser app is served from, when that is not
	// the API's own origin. Empty means they share one, which is how a
	// deployment serves the built SPA.
	Frontend  string
	MCPOrigin string
}

// Page returns a browser location for path. With a separate frontend the URL
// leaves for that origin, so a redirect after sign-in lands on the app rather
// than on the API, which serves no pages.
func (s *Services) Page(path string) string {
	if s == nil || s.Frontend == "" {
		return path
	}

	return s.Frontend + path
}

func New(env *config.Env, app *laravel.App) Services {
	origin := env.String("MCP_ORIGIN")
	if origin == "" && app.Config().App.Env != config.Production {
		origin = "http://localhost:8000"
	}
	return Services{
		MCPOrigin: Frontend(origin),
		Live:      live.New(),
		Mail:      mailer.New(env, app.Config()),
		Frontend:  Frontend(env.String("FRONTEND_URL")),
	}
}

func From(ctx context.Context) *Services {
	return laravel.ServicesOf[*Services](ctx)
}

// Frontend validates a configured frontend origin. A value that isn't a bare
// http or https origin is ignored, so a settings mistake cannot turn every
// redirect into a link to somewhere else.
func Frontend(configured string) string {
	configured = strings.TrimRight(strings.TrimSpace(configured), "/")
	if configured == "" {
		return ""
	}
	parsed, err := url.Parse(configured)
	if err != nil || parsed.Host == "" || parsed.User != nil || parsed.Path != "" ||
		(parsed.Scheme != "http" && parsed.Scheme != "https") {
		return ""
	}

	return configured
}
