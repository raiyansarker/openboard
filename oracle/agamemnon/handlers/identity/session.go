package identity

import (
	"cmp"
	"context"
	"errors"
	"net/url"
	"strings"

	"app/models"
	"app/services"
	"go.laravel.com/auth"
	"go.laravel.com/auth/social"
	"go.laravel.com/config"
	"go.laravel.com/db"
	"go.laravel.com/routing"
	"go.laravel.com/str"
	"go.laravel.com/web"
)

func Providers(r *web.Request) *web.Response {
	cfg := config.From(r).Social
	names := []string{}
	for _, p := range []struct {
		name   string
		client *config.OAuthClient
	}{{"google", cfg.Google}, {"github", cfg.GitHub}} {
		if p.client != nil && p.client.ClientID != "" && p.client.ClientSecret != "" {
			names = append(names, p.name)
		}
	}
	return web.JSON(names)
}

func Redirect(r *web.Request) *web.Response {
	provider := social.Provider(r.PathValue("provider"))
	if provider != social.Google && provider != social.GitHub {
		return web.Abort(404)
	}
	type destination struct {
		Next string `json:"next"`
	}
	query, err := r.Query[destination]()
	if err != nil {
		return web.Fail(err)
	}
	r.Session().Put("destination."+string(provider), localPath(query.Next))
	return social.Redirect(r, provider)
}

// Only return to a known application resource, never a URL supplied by a provider.
func localPath(path string) string {
	if path == "/agents/authorize" {
		return path
	}
	for _, prefix := range []string{"/invitations/", "/organizations/", "/shared/"} {
		if id, ok := strings.CutPrefix(path, prefix); ok && routing.ULID(id) {
			return prefix + strings.ToLower(id)
		}
	}
	board, ok := strings.CutPrefix(path, "/b/")
	if !ok || len(board) < 26 || !routing.ULID(board[:26]) {
		return "/"
	}
	base, suffix := "/b/"+strings.ToLower(board[:26]), board[26:]
	switch suffix {
	case "", "/settings", "?chat=true":
		return base + suffix
	}
	if card, ok := strings.CutPrefix(suffix, "?card="); ok {
		id, comments := strings.CutSuffix(card, "&comments=true")
		if routing.ULID(id) {
			next := base + "?card=" + strings.ToLower(id)
			if comments {
				next += "&comments=true"
			}
			return next
		}
	}
	return "/"
}

func failedLogin(r *web.Request, path, reason string) *web.Response {
	app := services.From(r)
	if path == "/" {
		return web.Redirect(app.Page("/?login=" + reason))
	}
	query := url.Values{"error": {reason}}
	if invite, ok := strings.CutPrefix(path, "/invitations/"); ok {
		query.Set("invite", invite)
	} else {
		query.Set("next", path)
	}
	return web.Redirect(app.Page("/login?" + query.Encode()))
}

func providerAvatar(provider social.Provider, raw string) *string {
	if raw == "" || len(raw) > 4096 {
		return nil
	}
	u, err := url.Parse(raw)
	if err != nil || u.Scheme != "https" || u.User != nil {
		return nil
	}
	host := strings.ToLower(u.Host)
	if provider == social.GitHub && host == "avatars.githubusercontent.com" ||
		provider == social.Google && strings.HasSuffix(host, ".googleusercontent.com") {
		return &raw
	}
	return nil
}

func Callback(r *web.Request) *web.Response {
	provider := social.Provider(r.PathValue("provider"))
	if provider != social.Google && provider != social.GitHub {
		return web.Abort(404)
	}
	target, _ := r.Session().Pull[string]("destination." + string(provider))
	path := localPath(target)
	profile, err := social.User(r, provider)
	if err != nil || profile.ID == "" {
		return failedLogin(r, path, "failed")
	}
	email := strings.ToLower(strings.TrimSpace(profile.VerifiedEmail()))
	if email == "" {
		return failedLogin(r, path, "unverified")
	}
	avatar := providerAvatar(provider, profile.Avatar)
	var user models.User
	err = db.Transaction(r, func(ctx context.Context) error {
		var err error
		user, err = db.SelectOne[models.User](ctx, `SELECT u.* FROM users u JOIN accounts a ON a.user_id=u.id
 WHERE a.provider=? AND a.subject=?`, string(provider), profile.ID)
		var missing *db.NotFoundError
		if err == nil {
			if !user.ImageOverride && avatar != nil && (user.Image == nil || *user.Image != *avatar) {
				user, err = db.SelectOne[models.User](ctx, `UPDATE users SET image=?,updated_at=CURRENT_TIMESTAMP WHERE id=? AND image_override=FALSE RETURNING *`, *avatar, user.ID)
				if err != nil {
					return err
				}
			}
			if user.Email == email && user.EmailVerifiedAt != nil {
				return nil
			}
			// Invitations belong to the provider's current verified email. Sessions
			// established with an old email must not inherit the new inbox.
			user, err = db.SelectOne[models.User](ctx, `UPDATE users
				SET email=?,email_verified_at=CURRENT_TIMESTAMP,updated_at=CURRENT_TIMESTAMP WHERE id=? RETURNING *`, email, user.ID)
			if err != nil {
				return err
			}
			_, err = db.Exec(ctx, "DELETE FROM sessions WHERE user_id=?", user.ID)
			return err
		}
		if !errors.As(err, &missing) {
			return err
		}
		// An email match alone must never grant access to an existing account.
		user, err = db.SelectOne[models.User](ctx, `INSERT INTO users(id,name,email,image,password,email_verified_at,created_at,updated_at)
 VALUES (?,?,?,?,'',CURRENT_TIMESTAMP,CURRENT_TIMESTAMP,CURRENT_TIMESTAMP) ON CONFLICT(email) DO NOTHING RETURNING *`, str.ULID(), cmp.Or(profile.Name, profile.Nickname, email), email, avatar)
		if err != nil {
			return err
		}
		_, err = db.Exec(ctx, "INSERT INTO accounts(id,provider,subject,user_id) VALUES (?,?,?,?)", str.ULID(), string(provider), profile.ID, user.ID)
		return err
	})
	var missing *db.NotFoundError
	if errors.As(err, &missing) || db.IsUniqueViolation(err) {
		return failedLogin(r, path, "existing")
	}
	if err != nil {
		return web.Fail(err)
	}
	if err := auth.Login(r, &user, false); err != nil {
		return web.Fail(err)
	}
	// The browser lands here from the provider, so this last hop sends it to
	// the app when the app lives on its own origin.
	return web.Redirect(services.From(r).Page(path))
}

func Show(r *web.Request) *web.Response {
	user := models.CurrentUser(r)
	return web.JSON(map[string]any{"id": user.AuthIdentifier(), "name": user.Name, "email": user.Email, "image": user.Image})
}

func Logout(r *web.Request) *web.Response {
	// The connection rows used to disappear with the session row they pointed
	// at. Nothing deletes the session now, so the leases go explicitly.
	if _, err := db.Exec(r, "DELETE FROM board_connections WHERE session_id=?", r.Session().ID()); err != nil {
		return web.Fail(err)
	}
	if err := auth.LogoutCurrentDevice(r); err != nil {
		return web.Fail(err)
	}
	services.From(r).Live.Reauthorize()
	return web.NoContent()
}
