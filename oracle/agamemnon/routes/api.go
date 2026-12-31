package routes

import (
	"strings"

	"app/handlers/agents"
	"app/handlers/boards"
	"app/handlers/identity"
	"app/handlers/notifications"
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
	public := route.Middleware(private{}).Prefix("/public")
	public.Get("/{key}", boards.Public)
	public.Get("/{key}/media/{file}", boards.PublicMedia)
	public.Get("/{key}/cards/{card}/comments", boards.PublicComments).Where("card", routing.ULID)
	signed := route.Middleware(private{}, auth.Authenticate{}).Where("board", routing.ULID)
	signed.Get("/agents", agents.Index)
	signed.Get("/agents/authorize", agents.Preview)
	signed.Post("/agents/assignments/{request}", agents.DecideAssignment).Where("request", routing.ULID)
	signed.Post("/agents/authorize", agents.Authorize)
	signed.Delete("/agents/{grant}", agents.Revoke).Where("grant", routing.ULID)
	signed.Get("/session", identity.Show)
	signed.Patch("/session", identity.Update)
	teams := signed.Prefix("/organizations").Where("organization", routing.ULID).Where("member", routing.ULID)
	signed.Get("/organizations", organizations.Index)
	signed.Post("/organizations", organizations.Store)
	teams.Post("/{organization}/activate", organizations.Switch)
	teams.Patch("/{organization}", organizations.Rename)
	teams.Get("/{organization}/boards", boards.Picker)
	teams.Get("/{organization}/boards/{board}/cover", boards.PickerCover)
	teams.Post("/{organization}/boards", boards.Store)
	teams.Get("/{organization}/members", organizations.Members)
	teams.Patch("/{organization}/members/{member}", organizations.SetRole)
	teams.Delete("/{organization}/members/{member}", organizations.Remove)
	teams.Post("/{organization}/leave", organizations.Leave)
	teams.Get("/{organization}/invitations/mail", organizations.InvitationMail)
	teams.Get("/{organization}/invitations", organizations.Invitations)
	teams.Post("/{organization}/invitations", organizations.Invite)
	teams.Delete("/{organization}/invitations/{invitation}", organizations.Revoke).Where("invitation", routing.ULID)
	signed.Get("/invitations", organizations.Inbox)
	signed.Post("/invitations/{invitation}/accept", organizations.Accept).Where("invitation", routing.ULID)
	signed.Post("/invitations/{invitation}/decline", organizations.Decline).Where("invitation", routing.ULID)

	shared := signed.Prefix("/shared").Where("guest", routing.ULID)
	signed.Get("/shared", boards.Received)
	shared.Get("/{guest}", boards.Guest)
	// A picture on a shared board answers 404 to anyone without a verified
	// grant, including a browser with no session at all. Answering 401 instead
	// would turn a picture tag into a sign-in prompt and would confirm that the
	// link exists, so this one route is reachable without signing in.
	link := route.Middleware(private{}).Where("guest", routing.ULID)
	link.Get("/shared/{guest}/media/{file}", boards.GuestMedia)
	shared.Post("/{guest}", boards.Respond)
	shared.Get("/{guest}/cards/{card}/comments", boards.GuestComments).Where("card", routing.ULID)

	signed.Get("/notifications/preferences", notifications.Settings)
	signed.Patch("/notifications/preferences", notifications.Preference)
	signed.Patch("/notifications/preferences/digest", notifications.Digest)
	signed.Patch("/notifications/preferences/board", notifications.Board)
	signed.Get("/notifications", notifications.Index)
	signed.Get("/notifications/unread", notifications.Unread)
	signed.Post("/notifications/read", notifications.Mark)
	signed.Get("/work", boards.MyWork)
	teams.Get("/{organization}/members/{member}/work", boards.OpenAssignments)
	teams.Get("/{organization}/former-cards", boards.FormerCards)
	signed.Get("/boards", boards.Index)
	signed.Post("/boards", boards.Store)
	signed.Get("/boards/{board}", boards.Show)
	signed.Get("/boards/{board}/cover", boards.Cover)
	signed.Get("/boards/{board}/cards/{card}/photos/{photo}", boards.Photo).Where("card", routing.ULID).Where("photo", routing.ULID)
	signed.Get("/boards/{board}/sharing", boards.Sharing)
	signed.Get("/boards/{board}/guests", boards.Guests)
	signed.Post("/boards/{board}/guests", boards.ManageGuests)
	signed.Get("/boards/{board}/roster", boards.Contacts)
	signed.Get("/boards/{board}/people", boards.Roster)
	signed.Get("/boards/{board}/live", boards.Live)
	signed.Get("/boards/{board}/cards/{card}/comments", boards.Comments).Where("card", routing.ULID)
	signed.Get("/boards/{board}/organization", boards.Organization)
	signed.Post("/boards/{board}", boards.Update).Limits(web.Limits{Uploads: boards.UploadLimit})
}

func version(*web.Request) *web.Response {
	return web.JSON(map[string]string{"laravel": laravel.Version})
}

// Keep personal data, role decisions and sign-in redirects out of shared caches.
type private struct{}

func (private) Handle(r *web.Request, next web.Next) *web.Response {
	// Accept either ULID letter case in URLs. The database and socket
	// registry use the lowercase spelling generated by Laravel.
	for _, name := range []string{"organization", "member", "invitation", "board", "card", "guest"} {
		if id := r.PathValue(name); id != "" {
			r.SetPathValue(name, strings.ToLower(id))
		}
	}
	// Membership and session decisions must see writes from other requests.
	return next(r.WithContext(db.Writer(r.Context()))).WithHeader("Cache-Control", "private, no-store")
}
