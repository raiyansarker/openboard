package services

import (
	"context"

	"app/live"
	"app/mailer"

	laravel "go.laravel.com"
	"go.laravel.com/config"
)

type Services struct {
	Live *live.Hub
	Mail *mailer.Mail
}

func New(env *config.Env, app *laravel.App) Services {
	return Services{
		Live: live.New(),
		Mail: mailer.New(env, app.Config()),
	}
}

func From(ctx context.Context) *Services {
	return laravel.ServicesOf[*Services](ctx)
}
