package bootstrap

import (
	"log/slog"
	"time"

	laravel "go.laravel.com"
	"go.laravel.com/auth"
	"go.laravel.com/config"
	"go.laravel.com/db"
	"go.laravel.com/db/sqlite"
	"go.laravel.com/middleware"

	"app/commands"
	"app/database/migrations"
	"app/database/schema"
	"app/handlers/identity"
	"app/jobs"
	"app/listeners"
	"app/mail/loops"
	"app/mailer"
	"app/models"
	"app/routes"
	"app/services"
)

func Options() laravel.Options {
	return laravel.Options{
		Routes: laravel.Routes{
			Web:    routes.Web,
			Bare:   routes.Agents,
			API:    routes.API,
			Health: "/up",
		},
		Middleware: func(m *laravel.Middleware, cfg *config.Config) {
			// The guard runs after the session guard has loaded the user: it
			// signs out a session the provider has since moved to another
			// address, which used to be done by deleting the user's sessions.
			m.Web.Append(auth.Session[models.User]{}, identity.Guard{})
			// API routes get the session middleware and the guard it derives,
			// not the rest of the web group, so the same check goes here.
			m.API.Append(identity.Guard{})
			// A cross-site page could otherwise write with the visitor's
			// session cookie, so every unsafe method names its origin.
			m.API.Append(identity.Origin{})

			m.StatefulAPI = true
		},
		// Transactional email goes through Loops, which renders the
		// designs in emails/. Registering it under a name means a
		// deployment can keep another default mailer for everything else.
		Register: func(app *laravel.Registrar) error {
			app.Mailer(mailer.Name, &loops.Transport{Key: app.Env().String("LOOPS_API_KEY")})

			// A frontend on its own origin, as a dev server is, calls the
			// API directly instead of through a proxy. That needs the exact
			// origin plus credentials, so the session cookie travels. With
			// no frontend origin the SPA is served from here and Laravel's
			// default CORS, which shares no credentials, stays in place.
			configured := app.Env().String("FRONTEND_URL")
			if origin := services.Frontend(configured); origin != "" {
				app.Middleware(func(m *laravel.Middleware) {
					m.Replace(middleware.HandleCORS{
						// The browser follows local media redirects when loading a shared cover.
						Paths:            []string{"api/*", "storage/private/local/*"},
						AllowedOrigins:   []string{origin},
						AllowCredentials: true,
						MaxAge:           time.Hour,
					})
				})
			} else if configured != "" {
				// Silently falling back would turn a stray path or trailing
				// word into CORS answers the browser refuses, which reads as a
				// broken application rather than a broken setting.
				slog.Warn("FRONTEND_URL is not a bare http or https origin, so it was ignored", "FRONTEND_URL", configured)
			} else if app.Env().String("APP_ENV", string(config.Production)) == string(config.Local) {
				slog.Warn(
					"FRONTEND_URL is empty, so cross-origin requests are answered without credentials and arrive signed out",
					"hint", "set it to the origin the dev server prints, for example http://localhost:5173",
				)
			}

			return nil
		},
		Drivers:    []db.Driver{sqlite.Driver},
		Migrations: migrations.All,
		Schema:     schema.Dumps,

		Commands:  commands.All,
		Schedule:  commands.Schedule,
		Listeners: listeners.All,
		Jobs:      jobs.All,

		Services: laravel.BuildServices(services.New),
	}
}
