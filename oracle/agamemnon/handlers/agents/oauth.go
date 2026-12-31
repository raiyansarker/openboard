// Package agents authorizes desktop MCP clients for selected boards.
package agents

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"net/url"
	"regexp"
	"slices"
	"strconv"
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
const assignScope = "board:assign"
const edit = read + " " + writeScope

var supportedScopes = []string{read, writeScope, commentScope, assignScope}

// Canonical order keeps consent, token responses and refresh requests consistent.
func normalizeScope(raw string) string {
	fields := strings.Fields(raw)
	if !slices.Contains(fields, read) || (slices.Contains(fields, assignScope) && !slices.Contains(fields, writeScope)) {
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

func origin(r context.Context) string {
	raw := services.From(r).MCPOrigin
	u, err := url.Parse(raw)
	if err != nil || strings.ContainsAny(raw, "?#") || u.RawQuery != "" || u.Fragment != "" || (u.Scheme != "https" && !loopback(u)) {
		return ""
	}
	enabled, err := db.SelectOne[bool](r, "SELECT enabled FROM mcp_access WHERE id=1")
	if err != nil || !enabled {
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
		Statement string   `json:"software_statement"`
		ClientID  string   `json:"client_id"`
		Publisher string   `json:"publisher"`
	}]()
	if err != nil || input.ClientID != "" || input.Publisher != "" || strings.TrimSpace(input.Name) != input.Name || !namePattern.MatchString(input.Name) || len(input.Redirects) != 1 || (input.Method != "" && input.Method != "none") {
		return failure(400, "invalid_client_metadata")
	}
	uri := input.Redirects[0]
	u, err := url.Parse(uri)
	if err != nil || !loopback(u) || u.Port() == "" || u.User != nil || u.Fragment != "" || u.RawQuery != "" || strings.ContainsAny(uri, "\\?#") || len(uri) > 512 {
		return failure(400, "invalid_redirect_uri")
	}
	if port, err := strconv.ParseUint(u.Port(), 10, 16); err != nil || port == 0 {
		return failure(400, "invalid_redirect_uri")
	}
	proof, ok := verifyPublisher(r, input.Statement, input.Name, uri)
	if !ok {
		return failure(400, "invalid_software_statement")
	}
	var until *int64
	if proof.ExpiresAt != nil {
		expiry := proof.ExpiresAt.Unix()
		until = &expiry
	}
	id := str.ULID()
	err = db.Transaction(r, func(ctx context.Context) error {
		if _, err := db.Exec(ctx, `DELETE FROM mcp_clients WHERE created_at<unixepoch()-2592000 AND NOT EXISTS(SELECT 1 FROM mcp_grants WHERE client_id=mcp_clients.id AND expires_at>unixepoch())`); err != nil {
			return err
		}
		_, err := db.SelectOne[string](ctx, `INSERT INTO mcp_clients(id,name,redirect_uri,publisher,publisher_key,bound_challenge,attest_until)
 VALUES(?,?,?,nullif(?,''),nullif(?,''),nullif(?,''),?) ON CONFLICT DO NOTHING RETURNING id`, id, input.Name, uri, proof.Issuer, services.From(r).Publishers[proof.Issuer], proof.Challenge, until)
		return err
	})
	if db.IsNotFound(err) {
		return failure(400, "invalid_software_statement")
	}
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
	Publisher                      string `json:"publisher,omitempty"`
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
	if !validChallenge(a.challenge) || q.Get("code_challenge_method") != "S256" || q.Get("response_type") != "code" || a.resource != origin(r)+"/mcp" || a.Scope == "" {
		return request{}, false
	}
	client, err := db.SelectOne[registration](r, `SELECT name,coalesce(publisher,'') AS publisher,coalesce(publisher_key,'') AS publisher_key FROM mcp_clients
 WHERE id=? AND redirect_uri=? AND (publisher IS NULL OR (bound_challenge=? AND attest_until>unixepoch()))`, a.id, a.Redirect, a.challenge)
	a.Client, a.Publisher = client.Name, client.Publisher
	return a, err == nil && client.trusted(r) && (!q.Has("client_name") || q.Get("client_name") == client.Name)
}

func Preview(r *web.Request) *web.Response {
	a, ok := parse(r)
	if !ok {
		return failure(400, "invalid_request")
	}
	// Browsing organizations during consent must not change the session's workspace.
	type choice struct {
		ID             string `json:"id"`
		Title          string `json:"title"`
		OrganizationID string `json:"organizationId"`
		MemberID       string `json:"memberId"`
	}
	boards, err := db.Select[choice](r, `SELECT b.id,b.title,b.organization_id,m.id AS member_id
 FROM memberships m JOIN boards b ON b.organization_id=m.organization_id
 WHERE m.user_id=? ORDER BY b.title,b.id`, models.CurrentUser(r).ID)
	if err != nil {
		return web.Fail(err)
	}
	if boards == nil {
		boards = []choice{}
	}
	return web.JSON(struct {
		request
		Boards []choice `json:"boards"`
	}{a, boards})
}

func Authorize(r *web.Request) *web.Response {
	a, ok := parse(r)
	if !ok {
		return failure(400, "invalid_request")
	}
	in, err := r.JSON[struct {
		OrganizationID string   `json:"organizationId"`
		BoardIDs       []string `json:"boardIds"`
		BoardID        string   `json:"boardId"`
		MemberID       string   `json:"memberId"`
		Scope          string   `json:"scope"`
		Approve        bool     `json:"approve"`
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
		if in.Scope == "" {
			return failure(400, "invalid_scope")
		}
		for _, permission := range strings.Fields(in.Scope) {
			if !permits(a.Scope, permission) {
				return failure(400, "invalid_scope")
			}
		}
		baseScope := read
		if permits(in.Scope, writeScope) {
			baseScope = edit
		}
		if in.BoardIDs == nil {
			in.BoardIDs = []string{in.BoardID}
		} else if len(in.BoardIDs) == 0 || in.BoardID != "" {
			return failure(400, "invalid_request")
		}
		seen := make(map[string]bool)
		for _, id := range in.BoardIDs {
			if seen[id] {
				return failure(400, "invalid_request")
			}
			seen[id] = true
		}
		code := secret()
		user := models.CurrentUser(r)
		err = db.Transaction(r, func(ctx context.Context) error {
			if _, err := db.Exec(ctx, "DELETE FROM mcp_grants WHERE expires_at<=unixepoch()"); err != nil {
				return err
			}
			if a.Publisher != "" {
				if _, err := db.SelectOne[string](ctx, `UPDATE mcp_clients SET attest_until=0 WHERE id=? AND bound_challenge=? AND attest_until>unixepoch() RETURNING id`, a.id, a.challenge); err != nil {
					return err
				}
			}
			// Legacy approvals are bound to the active membership. Organization
			// links explicitly bind the selected membership and organization.
			member := workspace.Active(r)
			if in.OrganizationID != "" {
				member = in.MemberID
			}
			grantID, err := db.SelectOne[string](ctx, `INSERT INTO mcp_grants(multi_board,id,member_id,board_id,client_id,client,email,scope,can_comment,can_assign,expires_at,resource,code_hash,challenge,redirect_uri)
 SELECT ?,?,m.id,b.id,?,?,?,?,?,?,unixepoch()+60,?,?,?,? FROM boards b JOIN (`+workspace.Current+`) m ON m.organization_id=b.organization_id WHERE b.id=? AND m.id=? AND (?='' OR m.organization_id=?) AND (SELECT enabled FROM mcp_access WHERE id=1)=1 AND EXISTS (SELECT 1 FROM mcp_clients WHERE id=? AND name=? AND redirect_uri=?) RETURNING id`,
				len(in.BoardIDs) > 1, str.ULID(), a.id, a.Client, user.Email, baseScope, permits(in.Scope, commentScope), permits(in.Scope, assignScope), a.resource, digest(code), a.challenge, a.Redirect, user.ID, member, in.BoardIDs[0], in.MemberID, in.OrganizationID, in.OrganizationID, a.id, a.Client, a.Redirect)
			if err != nil {
				return err
			}
			for _, id := range in.BoardIDs[1:] {
				if _, err := db.SelectOne[string](ctx, `INSERT INTO mcp_grant_boards(grant_id,board_id)
                SELECT ?,b.id FROM boards b JOIN memberships m ON m.organization_id=b.organization_id
                WHERE m.id=? AND b.id=? RETURNING board_id`, grantID, in.MemberID, id); err != nil {
					return err
				}
			}
			return nil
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
