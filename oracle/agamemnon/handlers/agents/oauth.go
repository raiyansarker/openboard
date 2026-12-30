// Package agents authorizes desktop MCP clients for one board at a time.
package agents

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"net/url"
	"regexp"
	"slices"
	"strings"

	"app/models"
	"app/services"
	"app/workspace"
	"go.laravel.com/db"
	"go.laravel.com/str"
	"go.laravel.com/web"
)

type object = map[string]any

const read = "board:read"
const writeScope = "board:write"
const commentScope = "board:comment"
const edit = read + " " + writeScope

var supportedScopes = []string{read, writeScope, commentScope}

// Canonical order keeps consent, token responses and refresh requests consistent.
func normalizeScope(raw string) string {
	fields := strings.Fields(raw)
	if !slices.Contains(fields, read) {
		return ""
	}
	var result []string
	for _, permission := range supportedScopes {
		if slices.Contains(fields, permission) {
			result = append(result, permission)
		}
	}
	if len(result) != len(fields) {
		return ""
	}
	return strings.Join(result, " ")
}

func permits(scope, permission string) bool {
	return slices.Contains(strings.Fields(scope), permission)
}

func origin(r *web.Request) string {
	raw := services.From(r).MCPOrigin
	u, err := url.Parse(raw)
	if err != nil || strings.ContainsAny(raw, "?#") || u.RawQuery != "" || u.Fragment != "" || (u.Scheme != "https" && !loopback(u)) {
		return ""
	}
	return raw
}

func loopback(u *url.URL) bool {
	return u.Scheme == "http" && (u.Hostname() == "127.0.0.1" || u.Hostname() == "localhost" || u.Hostname() == "::1")
}

func failure(status int, code string) *web.Response {
	return web.JSON(object{"error": code}).WithStatus(status)
}

func Resource(r *web.Request) *web.Response {
	base := origin(r)
	if base == "" {
		return failure(404, "disabled")
	}
	return web.JSON(object{"resource": base + "/mcp", "authorization_servers": []string{base}, "scopes_supported": supportedScopes, "bearer_methods_supported": []string{"header"}})
}

func Metadata(r *web.Request) *web.Response {
	base := origin(r)
	if base == "" {
		return failure(404, "disabled")
	}
	ui := services.From(r).Frontend
	if ui == "" {
		ui = base
	}
	return web.JSON(object{
		"issuer":                                base,
		"authorization_endpoint":                ui + "/agents/authorize",
		"token_endpoint":                        base + "/oauth/token",
		"registration_endpoint":                 base + "/oauth/register",
		"response_types_supported":              []string{"code"},
		"grant_types_supported":                 []string{"authorization_code", "refresh_token"},
		"code_challenge_methods_supported":      []string{"S256"},
		"token_endpoint_auth_methods_supported": []string{"none"},
		"scopes_supported":                      supportedScopes,
	})
}

var namePattern = regexp.MustCompile(`^[a-zA-Z0-9][a-zA-Z0-9 ._()+/-]{0,63}$`)

func Register(r *web.Request) *web.Response {
	if origin(r) == "" {
		return failure(404, "disabled")
	}
	input, err := r.JSON[struct {
		Name      string   `json:"client_name"`
		Redirects []string `json:"redirect_uris"`
		Method    string   `json:"token_endpoint_auth_method"`
	}]()
	if err != nil || !namePattern.MatchString(input.Name) || len(input.Redirects) != 1 || (input.Method != "" && input.Method != "none") {
		return failure(400, "invalid_client_metadata")
	}
	uri := input.Redirects[0]
	u, err := url.Parse(uri)
	if err != nil || !loopback(u) || u.Port() == "" || u.User != nil || u.Fragment != "" || u.RawQuery != "" || strings.ContainsAny(uri, "\\?#") || len(uri) > 512 {
		return failure(400, "invalid_redirect_uri")
	}
	id := str.ULID()
	err = db.Transaction(r, func(ctx context.Context) error {
		if _, err := db.Exec(ctx, `DELETE FROM mcp_clients WHERE created_at<unixepoch()-2592000 AND NOT EXISTS(SELECT 1 FROM mcp_grants WHERE client_id=mcp_clients.id AND expires_at>unixepoch())`); err != nil {
			return err
		}
		_, err := db.Exec(ctx, "INSERT INTO mcp_clients(id,name,redirect_uri) VALUES(?,?,?)", id, input.Name, uri)
		return err
	})
	if err != nil {
		return web.Fail(err)
	}
	return web.JSON(object{"client_id": id, "client_name": input.Name, "redirect_uris": input.Redirects, "token_endpoint_auth_method": "none", "grant_types": []string{"authorization_code", "refresh_token"}, "response_types": []string{"code"}}).WithStatus(201)
}

func digest(s string) string {
	sum := sha256.Sum256([]byte(s))
	return base64.RawURLEncoding.EncodeToString(sum[:])
}

func secret() string {
	var b [32]byte
	rand.Read(b[:])
	return base64.RawURLEncoding.EncodeToString(b[:])
}

type request struct {
	Client                         string `json:"client"`
	Scope                          string `json:"scope"`
	Redirect                       string `json:"redirectUri"`
	id, state, challenge, resource string
}

func parse(r *web.Request) (request, bool) {
	q, err := url.ParseQuery(r.URL.RawQuery)
	if err != nil || origin(r) == "" || len(r.URL.RawQuery) > 8192 {
		return request{}, false
	}
	for _, v := range q {
		if len(v) != 1 {
			return request{}, false
		}
	}
	a := request{id: q.Get("client_id"), Redirect: q.Get("redirect_uri"), Scope: q.Get("scope"), state: q.Get("state"), challenge: q.Get("code_challenge"), resource: q.Get("resource")}
	if a.Scope == "" {
		a.Scope = read
	}
	a.Scope = normalizeScope(a.Scope)
	b, err := base64.RawURLEncoding.Strict().DecodeString(a.challenge)
	if err != nil || len(b) != 32 || len(a.challenge) != 43 || q.Get("code_challenge_method") != "S256" || q.Get("response_type") != "code" || a.resource != origin(r)+"/mcp" || a.Scope == "" {
		return request{}, false
	}
	a.Client, err = db.SelectOne[string](r, "SELECT name FROM mcp_clients WHERE id=? AND redirect_uri=?", a.id, a.Redirect)
	return a, err == nil
}

func Preview(r *web.Request) *web.Response {
	a, ok := parse(r)
	if !ok {
		return failure(400, "invalid_request")
	}
	return web.JSON(a)
}

func Authorize(r *web.Request) *web.Response {
	a, ok := parse(r)
	if !ok {
		return failure(400, "invalid_request")
	}
	in, err := r.JSON[struct {
		BoardID string `json:"boardId"`
		Scope   string `json:"scope"`
		Approve bool   `json:"approve"`
	}]()
	if err != nil {
		return failure(400, "invalid_request")
	}
	params := url.Values{}
	if a.state != "" {
		params.Set("state", a.state)
	}
	if !in.Approve {
		params.Set("error", "access_denied")
	} else {
		in.Scope = normalizeScope(in.Scope)
		if in.Scope == "" || (permits(in.Scope, writeScope) && !permits(a.Scope, writeScope)) || (permits(in.Scope, commentScope) && !permits(a.Scope, commentScope)) {
			return failure(400, "invalid_scope")
		}
		baseScope := read
		if permits(in.Scope, writeScope) {
			baseScope = edit
		}
		code := secret()
		user := models.CurrentUser(r)
		err = db.Transaction(r, func(ctx context.Context) error {
			if _, err := db.Exec(ctx, "DELETE FROM mcp_grants WHERE expires_at<=unixepoch()"); err != nil {
				return err
			}
			_, err := db.SelectOne[string](ctx, `INSERT INTO mcp_grants(id,member_id,board_id,client_id,client,email,scope,can_comment,expires_at,resource,code_hash,challenge,redirect_uri)
 SELECT ?,m.id,b.id,?,?,?,?,?,unixepoch()+60,?,?,?,? FROM boards b JOIN (`+workspace.Current+`) m ON m.organization_id=b.organization_id WHERE b.id=? RETURNING id`,
				str.ULID(), a.id, a.Client, user.Email, baseScope, permits(in.Scope, commentScope), a.resource, digest(code), a.challenge, a.Redirect, user.ID, workspace.Active(r), in.BoardID)
			return err
		})
		if db.IsNotFound(err) {
			return failure(403, "access_denied")
		}
		if err != nil {
			return web.Fail(err)
		}
		params.Set("code", code)
	}
	return web.JSON(object{"redirect": a.Redirect + "?" + params.Encode()})
}
