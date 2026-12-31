package tests

import (
	"net/http/httptest"
	"path/filepath"
	"testing"

	laravel "go.laravel.com"
	"go.laravel.com/config"

	"go.laravel.com/laraveltest"

	"app/bootstrap"
)

func New(t testing.TB, with ...laraveltest.Option) *laraveltest.Client {
	with = append([]laraveltest.Option{environment("sqlite::memory:"), laraveltest.RefreshDatabase}, with...)
	return laraveltest.New(t, bootstrap.Options(), with...)
}

// Server gives independent requests real commits and a shared temporary file.
// A transaction-scoped client alone cannot exercise WebSocket upgrades or WAL.
func Server(t testing.TB, with ...laraveltest.Option) (*laraveltest.Client, string) {
	t.Helper()
	options := bootstrap.Options()
	build := options.Services
	var app *laravel.App
	options.Services = func(env *config.Env, instance *laravel.App) any {
		app = instance
		return build(env, instance)
	}
	with = append([]laraveltest.Option{environment("sqlite:" + filepath.Join(t.TempDir(), "oracle.sqlite"))}, with...)
	client := laraveltest.New(t, options, with...)
	client.Command("migrate").AssertSuccessful()
	server := httptest.NewServer(app)
	t.Cleanup(server.Close)
	return client, server.URL
}

func environment(database string) laraveltest.Option {
	return laraveltest.Env(map[string]string{
		"APP_ENV":              "testing",
		"APP_DEBUG":            "true",
		"BCRYPT_ROUNDS":        "4",
		"BROADCAST_CONNECTION": "discard",
		"CACHE_STORE":          "memory",
		"FEATURE_STORE":        "memory",
		// Uploads stay on this machine: a test must never reach the bucket a
		// developer is really using.
		"FILESYSTEM_DISK":      "local",
		"MAIL_MAILER":          "log",
		"OTEL_SDK_DISABLED":    "true",
		"QUEUE_CONNECTION":     "sync",
		"SEARCH_ENGINE":        "database",
		"SESSION_DRIVER":       "cookie",
		"SESSION_TABLE":        "sessions",
		"DATABASE_URL":         database,
		"DB_CONNECTION":        "",
		"DB_READ_HOSTS":        "",
		"DB_WRITE_URL":         "",
		"SESSION_CONNECTION":   "",
		"APP_URL":              "http://localhost",
		"GOOGLE_CLIENT_ID":     "",
		"GOOGLE_CLIENT_SECRET": "",
		"GITHUB_CLIENT_ID":     "",
		"GITHUB_CLIENT_SECRET": "",
		"SMS_SENDER":           "log",
		"WORKFLOW_STORE":       "memory",

		// A developer's Loops key must never reach a test: the mail flows
		// assert that an unconfigured deployment stays usable, and tests that
		// send set these again with mailing(t).
		"LOOPS_API_KEY":                    "",
		"LOOPS_ORGANIZATION_INVITATION_ID": "",
		"LOOPS_BOARD_INVITATION_ID":        "",
		"LOOPS_ACTIVITY_ID":                "",
		"LOOPS_CARD_ASSIGNMENT_ID":         "",
		"LOOPS_ACTIVITY_DIGEST_ID":         "",
	})
}
