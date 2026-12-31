package agents

import (
	"context"
	"io"
	"mime"
	"net/url"
	"regexp"

	"app/models"
	"app/services"
	"app/workspace"
	"go.laravel.com/db"
	"go.laravel.com/web"
)

type grant struct {
	ID           string `json:"id"`
	MemberID     string `json:"-"`
	Client       string `json:"client"`
	Publisher    string `json:"publisher,omitempty"`
	PublisherKey string `json:"-"`
	MultiBoard   bool   `json:"-"`
	BoardID      string `json:"boardId"`
	Title        string `json:"title"`
	CanAssign    bool   `json:"-"`
	CanComment   bool   `json:"-"`
	Scope        string `json:"scope"`
	LastUsedAt   *int64 `json:"lastUsedAt"`
	ExpiresAt    int64  `json:"expiresAt"`
}

func Index(r *web.Request) *web.Response {
	type choice struct {
		ID    string `json:"id"`
		Title string `json:"title"`
	}
	user := models.CurrentUser(r)
	boards, err := db.Select[choice](r, `SELECT b.id,b.title FROM boards b JOIN (`+workspace.Current+`) m ON m.organization_id=b.organization_id ORDER BY b.title,b.id`, user.ID, workspace.Active(r))
	if err != nil {
		return web.Fail(err)
	}
	grants, err := db.Select[grant](r, `SELECT g.id,g.client,CASE WHEN g.multi_board THEN '' ELSE g.board_id END AS board_id,
 CASE WHEN g.multi_board THEN (SELECT group_concat(t.title, ', ' ORDER BY t.title,t.id)
 FROM mcp_grant_boards gb JOIN boards t ON t.id=gb.board_id AND t.organization_id=m.organization_id WHERE gb.grant_id=g.id)
 ELSE b.title END AS title,g.scope,g.can_comment,g.can_assign,g.expires_at,g.last_used_at,
 coalesce(c.publisher,'') AS publisher,coalesce(c.publisher_key,'') AS publisher_key
 FROM mcp_grants g JOIN mcp_clients c ON c.id=g.client_id AND c.name=g.client JOIN memberships m ON m.id=g.member_id JOIN boards b ON b.id=g.board_id WHERE m.user_id=? AND g.expires_at>unixepoch() ORDER BY g.id DESC`, user.ID)
	if err != nil {
		return web.Fail(err)
	}
	for i := range grants {
		if !(registration{Publisher: grants[i].Publisher, PublisherKey: grants[i].PublisherKey}).trusted(r) {
			grants[i].Publisher = ""
		}
		if grants[i].CanComment {
			grants[i].Scope += " " + commentScope
		}
		if grants[i].CanAssign {
			grants[i].Scope += " " + assignScope
		}
	}
	if boards == nil {
		boards = []choice{}
	}
	if grants == nil {
		grants = []grant{}
	}
	// Keep the owner's recent edit history available after disconnecting.
	// Joining the current membership prevents a departed member from reading it.
	// Timestamps have second precision. Break ties by insertion order because
	// revisions are only comparable within a single board.
	type change struct {
		BoardID   string  `json:"boardId"`
		Title     string  `json:"title"`
		Revision  int64   `json:"revision"`
		Client    string  `json:"client"`
		Tool      string  `json:"tool"`
		Card      *string `json:"card"`
		CreatedAt int64   `json:"createdAt"`
	}
	changes, err := db.Select[change](r, `SELECT c.board_id,b.title,c.revision,c.client,c.tool,k.title AS card,c.created_at
 FROM mcp_changes c JOIN memberships m ON m.id=c.member_id
 JOIN boards b ON b.id=c.board_id AND b.organization_id=m.organization_id
 LEFT JOIN cards k ON k.board_id=b.id AND k.id=c.card_id
 WHERE m.user_id=? ORDER BY c.created_at DESC,c.rowid DESC LIMIT 20`, user.ID)
	if err != nil {
		return web.Fail(err)
	}
	if changes == nil {
		changes = []change{}
	}
	server := origin(r)
	if server != "" {
		server += "/mcp"
	}
	pending, err := assignments(r, r, "")
	if err != nil {
		return web.Fail(err)
	}
	return web.JSON(object{"assignments": pending, "boards": boards, "grants": grants, "serverUrl": server, "changes": changes})
}

// Cascades remove the selected board IDs before the commit notification.
func notifyRevocation(r *web.Request, board string) {
	live := services.From(r).Live
	if board == "*" {
		live.Reauthorize()
		return
	}
	live.Notify(board)
}

func Revoke(r *web.Request) *web.Response {
	board, err := db.SelectOne[string](r, `DELETE FROM mcp_grants WHERE id=? AND member_id IN (SELECT id FROM memberships WHERE user_id=?) RETURNING CASE WHEN multi_board THEN '*' ELSE board_id END`, r.PathValue("grant"), models.CurrentUser(r).ID)
	if db.IsNotFound(err) {
		return failure(404, "unknown_grant")
	}
	if err != nil {
		return web.Fail(err)
	}
	notifyRevocation(r, board)
	return web.NoContent()
}

// The original scope column is constrained to the two initial access levels.
const grantedScope = `scope || CASE WHEN can_comment=1 THEN ' board:comment' ELSE '' END || CASE WHEN can_assign=1 THEN ' board:assign' ELSE '' END`

var verifier = regexp.MustCompile(`^[A-Za-z0-9._~-]{43,128}$`)

// Describe how to retry without echoing credentials or revealing which
// client, code, member or token matched a stored grant.
func tokenError(code, description string) *web.Response {
	return web.JSON(object{"error": code, "error_description": description}).WithStatus(400)
}

// Both redemption and rotation replace credentials atomically. A spent
// refresh token invalidates its family even if the caller lacks the new one.
func Token(r *web.Request) *web.Response {
	base := origin(r)
	media, _, _ := mime.ParseMediaType(r.Header.Get("Content-Type"))
	if base == "" {
		return failure(404, "disabled")
	}
	if media != "application/x-www-form-urlencoded" {
		return tokenError("invalid_request", "Use application/x-www-form-urlencoded for the token request.")
	}
	body, err := io.ReadAll(io.LimitReader(r.Body, 16385))
	if err != nil || len(body) > 16384 {
		return tokenError("invalid_request", "Send a complete form of at most 16384 bytes.")
	}
	p, err := url.ParseQuery(string(body))
	if err != nil {
		return tokenError("invalid_request", "Check the form encoding.")
	}
	for _, v := range p {
		if len(v) != 1 {
			return tokenError("invalid_request", "Send each form parameter only once.")
		}
	}
	resource := base + "/mcp"
	if p.Get("resource") != resource {
		return tokenError("invalid_target", "Use the exact server URL from Connected agents, including /mcp, as the resource.")
	}
	grantType := p.Get("grant_type")
	if grantType != "authorization_code" && grantType != "refresh_token" {
		return tokenError("unsupported_grant_type", "Use authorization_code or refresh_token.")
	}
	access, refresh := secret(), secret()
	var scope, reused string
	err = db.Transaction(r, func(ctx context.Context) error {
		client, err := db.SelectOne[registration](ctx, `SELECT name, coalesce(publisher,'') AS publisher,coalesce(publisher_key,'') AS publisher_key FROM mcp_clients WHERE id=?`, p.Get("client_id"))
		if err != nil {
			return err
		}
		if !client.trusted(r) {
			return errGrant
		}
		var condition string
		args := []any{digest(access), digest(refresh), p.Get("client_id"), resource, client.Name}
		if grantType == "authorization_code" {
			if !verifier.MatchString(p.Get("code_verifier")) {
				return errGrant
			}
			condition = "code_hash=? AND challenge=? AND redirect_uri=?"
			args = append(args, digest(p.Get("code")), digest(p.Get("code_verifier")), p.Get("redirect_uri"))
		} else {
			hash := digest(p.Get("refresh_token"))
			var err error
			reused, err = db.SelectOne[string](ctx, `DELETE FROM mcp_grants WHERE client_id=? AND id=(SELECT grant_id FROM mcp_used_refresh WHERE hash=?) RETURNING CASE WHEN multi_board THEN '*' ELSE board_id END`, p.Get("client_id"), hash)
			if !db.IsNotFound(err) {
				return err
			}
			condition = "refresh_hash=? AND (?='' OR (" + grantedScope + ")=?)"
			args = append(args, hash, p.Get("scope"), normalizeScope(p.Get("scope")))
			if _, err = db.Exec(ctx, `INSERT INTO mcp_used_refresh(hash,grant_id) SELECT refresh_hash,id FROM mcp_grants WHERE refresh_hash=?`, hash); err != nil {
				return err
			}
		}
		scope, err = db.SelectOne[string](ctx, `UPDATE mcp_grants SET code_hash=NULL,challenge=NULL,redirect_uri=NULL,
 access_hash=?,access_until=unixepoch()+900,refresh_hash=?,expires_at=unixepoch()+2592000
 WHERE client_id=? AND resource=? AND client=? AND expires_at>unixepoch() AND EXISTS(
 SELECT 1 FROM memberships m JOIN users u ON u.id=m.user_id JOIN boards b ON b.organization_id=m.organization_id
 WHERE m.id=mcp_grants.member_id AND b.id=mcp_grants.board_id AND u.email=mcp_grants.email)
 AND `+condition+" RETURNING "+grantedScope, args...)
		return err
	})
	if reused != "" && err == nil {
		notifyRevocation(r, reused)
		err = errGrant
	}
	if db.IsNotFound(err) || err == errGrant {
		if grantType == "refresh_token" {
			return tokenError("invalid_grant", "The refresh token could not renew this connection. Use the original scope or reconnect for a new approval.")
		}
		return tokenError("invalid_grant", "Start a new approval. Redeem the code once within 60 seconds using the same client, redirect URI and PKCE verifier.")
	}
	if err != nil {
		return web.Fail(err)
	}
	return web.JSON(object{"access_token": access, "token_type": "Bearer", "refresh_token": refresh, "scope": scope, "expires_in": 900})
}
