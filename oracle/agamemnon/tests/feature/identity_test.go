package feature_test

import (
	"net/url"
	"strings"
	"testing"

	"app/tests"
	"go.laravel.com/auth/social"
	"go.laravel.com/db"
	"go.laravel.com/laraveltest"
	"go.laravel.com/routing"
	"go.laravel.com/str"
)

type account struct {
	ID    string `json:"id"`
	Name  string `json:"name"`
	Email string `json:"email"`
}

func signIn(t *testing.T, client *laraveltest.Client, name string) account {
	t.Helper()
	email := strings.ToLower(name) + "@example.org"
	google := client.WithoutRedirects().FakeSocial(social.Google, &social.Profile{
		ID: "provider-" + name, Name: name, Email: email, EmailVerified: true,
	})
	google.Get("/api/auth/google/redirect").AssertRedirect("https://social.fake/google/authorize")
	google.Get("/api/auth/google/callback").AssertRedirect("/")
	user := client.GetJSON("/api/session").AssertOK().JSON[account]()
	if !routing.ULID(user.ID) || user.Name != name || user.Email != email {
		t.Fatalf("unexpected account %+v", user)
	}
	return user
}

func TestSessionBoundariesAndSignOut(t *testing.T) {
	client := tests.New(t)
	for _, path := range []string{"/api/session", "/api/organizations", "/api/boards", "/api/invitations"} {
		client.GetJSON(path).AssertUnauthorized()
	}
	user := signIn(t, client, "Athena")
	client.GetJSON("/api/session").AssertHeader("Cache-Control", "private, no-store")
	// The session lives in its cookie: there is no row to read or to prune.
	client.AssertDatabaseCount("sessions", 0)
	client.AssertDatabaseHas("accounts", db.Values{"user_id": user.ID, "provider": "google", "subject": "provider-Athena"})
	client.WithHeader("Sec-Fetch-Site", "cross-site").GetJSON("/api/session").AssertUnauthorized()
	other := client.NewBrowser()
	if signIn(t, other, "Athena").ID != user.ID {
		t.Fatal("repeat login changed the account")
	}
	client.AssertDatabaseCount("users", 1).AssertDatabaseCount("accounts", 1)
	client.PostJSON("/api/logout", struct{}{}).AssertNoContent()
	client.GetJSON("/api/session").AssertUnauthorized()
	other.GetJSON("/api/session").AssertOK()
}

func TestUnverifiedEmailsAndMatchingProviderEmailsDoNotGrantAccess(t *testing.T) {
	client := tests.New(t)
	client.WithoutRedirects().FakeSocial(social.Google, &social.Profile{
		ID: "unverified", Email: "athena@example.org",
	}).Get("/api/auth/google/callback").AssertRedirect("/?login=unverified")
	client.GetJSON("/api/session").AssertUnauthorized()
	client.AssertDatabaseCount("users", 0)
	user := signIn(t, client, "Athena")
	second := client.NewBrowser()
	second.WithoutRedirects().FakeSocial(social.GitHub, &social.Profile{
		ID: "github-2", Email: strings.ToUpper(user.Email), EmailVerified: true,
	}).Get("/api/auth/github/callback").AssertRedirect("/?login=existing")
	second.GetJSON("/api/session").AssertUnauthorized()
	client.AssertDatabaseCount("accounts", 1).AssertDatabaseCount("users", 1)
}

func TestVerifiedEmailChangesRevokeOldSessions(t *testing.T) {
	old := tests.New(t)
	user := signIn(t, old, "Athena")
	renewed := old.NewBrowser()
	renewed.WithoutRedirects().FakeSocial(social.Google, &social.Profile{
		ID: "provider-Athena", Name: "Athena", Email: "new@example.org", EmailVerified: true,
	}).Get("/api/auth/google/callback").AssertRedirect("/")
	old.GetJSON("/api/session").AssertUnauthorized()
	current := renewed.GetJSON("/api/session").AssertOK().JSON[account]()
	if current.ID != user.ID || current.Email != "new@example.org" {
		t.Fatalf("wrong identity %+v", current)
	}
}

func TestOAuthOnlyReturnsToKnownLinks(t *testing.T) {
	client := tests.New(t)
	id := str.ULID()
	for _, link := range []struct{ next, want string }{
		{"/b/" + strings.ToUpper(id), "/b/" + id},
		{"/agents/authorize", "/agents/authorize"},
		{"/agents/authorize?redirect_uri=https://example.org", "/"},
		{"/invitations/" + id, "/invitations/" + id},
		{"/organizations/" + id, "/organizations/" + id},
		{"/shared/" + id, "/shared/" + id},
		{"/b/" + id + "/settings", "/b/" + id + "/settings"},
		{"/b/" + id + "?chat=true", "/b/" + id + "?chat=true"},
		{"/b/" + id + "?card=" + strings.ToUpper(id) + "&comments=true", "/b/" + id + "?card=" + id + "&comments=true"},
		{"/b/" + id + "?card=" + id + "&next=//example.org", "/"},
		{"/b/" + id + "?chat=true#extra", "/"},
		{"/shared/" + id + "/other", "/"},
		{"//example.org/", "/"},
		{"/b/" + id + "/extra", "/"},
		{"/b/invalid", "/"},
	} {
		guest := client.NewBrowser().WithoutRedirects().FakeSocial(social.GitHub, &social.Profile{
			ID: "github-1", Name: "Hector", Email: "hector@example.org", EmailVerified: true,
		})
		guest.Get("/api/auth/github/redirect?next=" + url.QueryEscape(link.next)).AssertRedirect("https://social.fake/github/authorize")
		guest.Get("/api/auth/github/callback").AssertRedirect(link.want)
		guest.GetJSON("/api/session").AssertOK()
	}
}

func TestOriginalOpenBoardCallbackPathsCompleteSignIn(t *testing.T) {
	for _, provider := range []social.Provider{social.Google, social.GitHub} {
		t.Run(string(provider), func(t *testing.T) {
			c := tests.New(t).WithoutRedirects().FakeSocial(provider, &social.Profile{
				ID: "provider-id", Name: "Athena", Email: "athena@example.org", EmailVerified: true,
			})
			name := string(provider)
			c.Get("/api/auth/" + name + "/redirect").AssertRedirect("https://social.fake/" + name + "/authorize")
			c.Get("/api/auth/callback/" + name).AssertRedirect("/")
			c.GetJSON("/api/session").AssertOK().AssertJSON(payload{"name": "Athena"})
		})
	}
}

func TestProviderDiscoveryAndAuthorizationRedirects(t *testing.T) {
	config := map[string]string{
		"GOOGLE_CLIENT_ID": "google-id", "GOOGLE_CLIENT_SECRET": "test-google-secret",
		"GITHUB_CLIENT_ID": "github-id", "GITHUB_CLIENT_SECRET": "test-github-secret",
		"GOOGLE_REDIRECT_URI": "http://localhost:5173/api/auth/callback/google",
		"GITHUB_REDIRECT_URI": "http://localhost:5173/api/auth/callback/github",
	}
	c := tests.New(t, laraveltest.Env(config)).WithoutRedirects()
	c.GetJSON("/api/auth/providers").AssertOK().AssertExactJSON([]string{"google", "github"})
	for _, provider := range []string{"google", "github"} {
		response := c.Get("/api/auth/" + provider + "/redirect")
		location, err := url.Parse(response.Header.Get("Location"))
		if err != nil || location.Scheme != "https" || location.Query().Get("client_id") != provider+"-id" ||
			location.Query().Get("redirect_uri") != config[strings.ToUpper(provider)+"_REDIRECT_URI"] ||
			location.Query().Get("state") == "" || location.Query().Has("client_secret") {
			t.Fatalf("wrong %s redirect", provider)
		}
	}
	c.Get("/api/auth/callback/unknown").AssertNotFound()
}

func TestDiscoveryAdvertisesOnlyCompleteProviderPairs(t *testing.T) {
	c := tests.New(t)
	c.GetJSON("/api/auth/providers").AssertOK().AssertExactJSON([]string{})
	github := tests.New(t, laraveltest.Env(map[string]string{
		"GOOGLE_CLIENT_ID": "incomplete", "GITHUB_CLIENT_ID": "github-id", "GITHUB_CLIENT_SECRET": "test-secret",
	}))
	github.GetJSON("/api/auth/providers").AssertOK().AssertExactJSON([]string{"github"})
}

func TestProviderAvatarsRespectProfileEdits(t *testing.T) {
	for provider, image := range map[social.Provider]string{
		social.Google: "https://lh3.googleusercontent.com/a/photo",
		social.GitHub: "https://avatars.githubusercontent.com/u/123?v=4",
	} {
		t.Run(string(provider), func(t *testing.T) {
			c := tests.New(t)
			login := func(photo string) *laraveltest.Client {
				b := c.NewBrowser()
				b.WithoutRedirects().FakeSocial(provider, &social.Profile{ID: "123", Name: "Ada", Email: "ada@example.org", EmailVerified: true, Avatar: photo}).Get("/api/auth/" + string(provider) + "/callback").AssertRedirect("/")
				return b
			}
			const path = "/api/session"
			b := login(image)
			b.GetJSON(path).AssertOK().AssertJSON(payload{"image": image})
			b.PatchJSON(path, payload{"name": "Ada L"}).AssertNoContent()
			next := image + "2"
			b = login(next)
			b.GetJSON(path).AssertOK().AssertJSON(payload{"image": next, "name": "Ada L"})
			b.PatchJSON(path, payload{"name": "Ada", "image": avatarURL(t, 64)}).AssertNoContent()
			row := b.GetJSON(path).AssertOK().JSON[saved]()
			link := avatarLink(t, b, row.ID)
			b = login(image)
			b.GetJSON(path).AssertOK().AssertJSON(payload{"image": link})
			b.PatchJSON(path, payload{"name": "Ada", "image": nil}).AssertNoContent()
			login(image).GetJSON(path).AssertOK().AssertJSON(payload{"image": nil})
		})
	}
}

func TestReturningUserPicksUpProviderAvatar(t *testing.T) {
	c := tests.New(t)
	user := signIn(t, c, "Athena")
	for _, photo := range []string{"http://lh3.googleusercontent.com/photo", "https://lh3.googleusercontent.com.example.org/a", "https://lh3.googleusercontent.com/a"} {
		b := c.NewBrowser()
		b.WithoutRedirects().FakeSocial(social.Google, &social.Profile{ID: "provider-Athena", Email: user.Email, EmailVerified: true, Avatar: photo}).Get("/api/auth/google/callback").AssertRedirect("/")
		var want any
		if photo == "https://lh3.googleusercontent.com/a" {
			want = photo
		}
		b.GetJSON("/api/session").AssertOK().AssertJSON(payload{"id": user.ID, "image": want})
	}
}
