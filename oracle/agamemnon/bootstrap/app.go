package bootstrap

import (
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
			API:    routes.API,
			Health: "/up",
		},
		Middleware: func(m *laravel.Middleware, cfg *config.Config) {
			m.Web.Append(auth.Session[models.User]{})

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
			if origin := services.Frontend(app.Env().String("FRONTEND_URL")); origin != "" {
				app.Middleware(func(m *laravel.Middleware) {
					m.Replace(middleware.HandleCORS{
						Paths:            []string{"api/*"},
						AllowedOrigins:   []string{origin},
						AllowCredentials: true,
						MaxAge:           time.Hour,
					})
				})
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
