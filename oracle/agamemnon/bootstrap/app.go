package bootstrap

import (
	laravel "go.laravel.com"
	"go.laravel.com/auth"
	"go.laravel.com/config"
	"go.laravel.com/db"
	"go.laravel.com/db/sqlite"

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
