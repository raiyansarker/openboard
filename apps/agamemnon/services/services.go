package services

import (
	"context"

	"app/live"

	laravel "go.laravel.com"
	"go.laravel.com/config"
)

type Services struct{ Live *live.Hub }

func New(env *config.Env, app *laravel.App) Services {
	return Services{Live: live.New(env.String("LIVE_LISTEN_URL", ""))}
}

func From(ctx context.Context) *Services {
	return laravel.ServicesOf[*Services](ctx)
}
