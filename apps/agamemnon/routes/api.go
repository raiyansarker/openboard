package routes

import (
	"app/handlers/boards"
	"app/handlers/identity"
	"app/handlers/organizations"
	laravel "go.laravel.com"
	"go.laravel.com/auth"
	"go.laravel.com/config"
	"go.laravel.com/db"
	"go.laravel.com/routing"
	"go.laravel.com/web"
)

func API(route *routing.Router, cfg *config.Config) {
	route.Get("/version", version)
	signed := route.Middleware(private{}, auth.Authenticate{})
	signed.Get("/session", identity.Show)
	teams := signed.Prefix("/organizations").Where("organization", routing.UUID).Where("member", routing.UUID)
	signed.Get("/organizations", organizations.Index)
	signed.Post("/organizations", organizations.Store)
	teams.Post("/{organization}/activate", organizations.Switch)
	teams.Patch("/{organization}", organizations.Rename)
	teams.Get("/{organization}/members", organizations.Members)
	teams.Patch("/{organization}/members/{member}", organizations.SetRole)
	teams.Delete("/{organization}/members/{member}", organizations.Remove)
	teams.Post("/{organization}/leave", organizations.Leave)
	teams.Get("/{organization}/invitations", organizations.Invitations)
	teams.Post("/{organization}/invitations", organizations.Invite)
	teams.Delete("/{organization}/invitations/{invitation}", organizations.Revoke).Where("invitation", routing.UUID)
	signed.Get("/invitations", organizations.Inbox)
	signed.Post("/invitations/{invitation}/accept", organizations.Accept).Where("invitation", routing.UUID)
	signed.Post("/invitations/{invitation}/decline", organizations.Decline).Where("invitation", routing.UUID)

	signed.Get("/boards", boards.Index)
	signed.Post("/boards", boards.Store)
	signed.Get("/boards/{board}", boards.Show)
	signed.Get("/boards/{board}/live", boards.Live)
	signed.Get("/boards/{board}/organization", boards.Organization)
	signed.Post("/boards/{board}", boards.Update)
}

func version(*web.Request) *web.Response {
	return web.JSON(map[string]string{"laravel": laravel.Version})
}

// Keep personal data, role decisions and sign-in redirects out of shared caches.
type private struct{}

func (private) Handle(r *web.Request, next web.Next) *web.Response {
	// Membership and session decisions must see writes from other requests.
	return next(r.WithContext(db.Writer(r.Context()))).WithHeader("Cache-Control", "private, no-store")
}
