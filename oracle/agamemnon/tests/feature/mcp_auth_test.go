package feature_test

import (
	"crypto/sha256"
	"encoding/base64"
	"net/url"
	"strings"
	"testing"

	"app/tests"
	"go.laravel.com/db"
	"go.laravel.com/laraveltest"
)

func TestMCPDelegation(t *testing.T) {
	const base = "http://localhost:8000"
	const callback = "http://127.0.0.1:6274/oauth/callback"
	owner := tests.New(t, laraveltest.Env(map[string]string{"MCP_ORIGIN": base}))
	signIn(t, owner, "Athena")
	team := createTeam(t, owner, "Olympus")
	peer, _ := join(t, owner, team, "Hera", "member")
	board := createBoard(t, owner, "kanban")
	agent := owner.NewBrowser()
	const metadata = "/.well-known/oauth-protected-resource/mcp"
	challenge := owner.PostJSON("/mcp", payload{}).AssertStatus(401).AssertDontSee("invalid_token").Header.Get("WWW-Authenticate")
	if challenge != `Bearer resource_metadata="`+base+metadata+`"` {
		t.Fatalf("expected a resource challenge without a scope override, got %q", challenge)
	}
	agent.GetJSON(metadata).AssertOK().AssertSee("board:read").AssertSee("board:write").AssertSee("board:comment").AssertSee("board:assign")
	agent.GetJSON("/.well-known/oauth-authorization-server").AssertOK()
	agent.PostJSON("/oauth/register", payload{"client_name": "Local", "redirect_uris": []string{"https://example.org/redirect"}}).AssertStatus(400)
	id := agent.PostJSON("/oauth/register", payload{"client_name": "MCP Inspector", "redirect_uris": []string{callback}, "token_endpoint_auth_method": "none"}).AssertStatus(201).JSON[map[string]any]()["client_id"].(string)
	verifier := strings.Repeat("z", 43)
	h := sha256.Sum256([]byte(verifier))
	params := url.Values{"client_id": {id}, "redirect_uri": {callback}, "resource": {base + "/mcp"}, "state": {"opaque"}, "scope": {"board:read"}, "code_challenge_method": {"S256"}, "code_challenge": {base64.RawURLEncoding.EncodeToString(h[:])}, "response_type": {"code"}}
	path := "/api/agents/authorize?" + params.Encode()
	owner.GetJSON(path + "&scope=board:write").AssertStatus(400)
	owner.GetJSON(path).AssertOK().AssertSee("MCP Inspector")
	decision := payload{"approve": true, "memberId": team.MemberID, "boardId": board.Board.ID, "scope": "board:read board:write"}
	owner.PostJSON(path, decision).AssertStatus(400)
	decision["scope"] = "board:read board:comment"
	owner.PostJSON(path, decision).AssertStatus(400)
	decision["scope"] = "board:read board:write board:comment"
	params.Set("scope", "board:comment board:read board:write")
	path = "/api/agents/authorize?" + params.Encode()
	denied := owner.PostJSON(path, payload{"approve": false}).AssertOK().JSON[map[string]string]()
	if !strings.Contains(denied["redirect"], "error=access_denied") {
		t.Fatal("expected denial")
	}
	// A different signed-in member cannot submit a stale consent page.
	peer.PostJSON(path, decision).AssertStatus(403)
	owner.AssertDatabaseCount("mcp_grants", 0)
	result := owner.PostJSON(path, decision).AssertOK().JSON[map[string]string]()
	u, err := url.Parse(result["redirect"])
	if err != nil || u.Query().Get("state") != "opaque" || u.Query().Get("code") == "" {
		t.Fatal("missing authorization code or state")
	}
	form := url.Values{"client_id": {id}, "grant_type": {"authorization_code"}, "code": {u.Query().Get("code")}, "redirect_uri": {callback}, "resource": {base + "/mcp"}, "code_verifier": {strings.Repeat("a", 43)}}
	agent.Post("/oauth/token", form).AssertStatus(400).AssertSee("invalid_grant").AssertSee("PKCE").
		AssertDontSee(form.Get("code_verifier")).AssertDontSee(form.Get("code"))
	form.Set("code_verifier", verifier)
	type tokens struct {
		Scope   string `json:"scope"`
		Access  string `json:"access_token"`
		Refresh string `json:"refresh_token"`
	}
	token := agent.Post("/oauth/token", form).AssertOK().JSON[tokens]()
	if token.Scope != decision["scope"] {
		t.Fatal("missing authorized scope")
	}
	agent.Post("/oauth/token", form).AssertStatus(400).AssertSee("60 seconds")
	grants := owner.GetJSON("/api/agents").AssertOK().JSON[struct {
		Grants []struct {
			ID string `json:"id"`
		} `json:"grants"`
	}]()
	if len(grants.Grants) != 1 {
		t.Fatal("expected one grant")
	}
	peer.DeleteJSON("/api/agents/" + grants.Grants[0].ID).AssertStatus(404)
	client := agent.WithToken(token.Access)
	info := payload{"name": "mcp-inspector-other", "version": "2.21.0"}
	msg := payload{"id": 1, "jsonrpc": "2.0", "method": "initialize", "params": payload{"protocolVersion": "2025-11-25", "clientInfo": info}}
	client.WithHeader("Origin", "https://other.example").PostJSON("/mcp", msg).AssertStatus(403)
	client.PostJSON("/mcp", msg).AssertOK().AssertSee("does not match")
	owner.AssertDatabaseCount("mcp_sessions", 0)
	// Inspector registers a display name but sends its implementation ID on the wire.
	info["name"] = "mcp-inspector"
	key := client.PostJSON("/mcp", msg).AssertOK().AssertSee("Open Board").Header.Get("Mcp-Session-Id")
	if key == "" {
		t.Fatal("missing transport session")
	}
	client = client.WithHeader("Mcp-Session-Id", key)
	client.PostJSON("/mcp", payload{"jsonrpc": "2.0", "method": "notifications/initialized"}).AssertStatus(202)
	msg["method"] = "tools/list"
	client.PostJSON("/mcp", msg).AssertOK().AssertSee("create_card")
	msg["method"] = "tools/call"
	msg["params"] = payload{"name": "create_card", "arguments": payload{"listId": board.Lists[0].ID, "title": "Delegated", "revision": 0}}
	client.PostJSON("/mcp", msg).AssertOK().AssertSee("Delegated")
	count, err := db.SelectOne[int](owner.Context(), "SELECT count(*) FROM mcp_changes WHERE board_id=? AND revision=1 AND member_id=? AND tool='create_card' AND client='MCP Inspector'", board.Board.ID, team.MemberID)
	if err != nil || count != 1 {
		t.Fatalf("missing attribution %v", err)
	}
	refresh := url.Values{"client_id": {id}, "resource": {base + "/mcp"}, "grant_type": {"refresh_token"}, "refresh_token": {token.Refresh}}
	refresh.Set("scope", "board:read board:admin")
	agent.Post("/oauth/token", refresh).AssertStatus(400)
	refresh.Set("scope", "board:write board:comment board:read")
	fresh := agent.Post("/oauth/token", refresh).AssertOK().JSON[tokens]()
	client.PostJSON("/mcp", msg).AssertStatus(401).AssertSee("invalid_token").
		AssertHeader("WWW-Authenticate", challenge+`, error="invalid_token"`).AssertDontSee(token.Access)
	if fresh.Scope != token.Scope {
		t.Fatal("refresh changed permissions")
	}
	newer := agent.WithToken(fresh.Access).WithHeader("Mcp-Session-Id", key)
	msg["method"] = "ping"
	newer.PostJSON("/mcp", msg).AssertOK()
	agent.Post("/oauth/token", refresh).AssertStatus(400).AssertSee("invalid_grant").
		AssertSee("refresh token").AssertDontSee(token.Refresh).AssertDontSee(fresh.Refresh)
	newer.PostJSON("/mcp", msg).AssertStatus(401)
	owner.GetJSON("/api/agents").AssertOK().AssertSee("Delegated")
	peer.GetJSON("/api/agents").AssertOK().AssertDontSee("Delegated")
}

func TestMCPTokenRequestErrors(t *testing.T) {
	agent := tests.New(t, laraveltest.Env(map[string]string{"MCP_ORIGIN": mcpOrigin}))
	agent.PostJSON("/oauth/token", payload{}).AssertStatus(400).AssertSee("invalid_request").AssertSee("application/x-www-form-urlencoded")
	form := url.Values{"grant_type": {"refresh_token"}, "resource": {"http://localhost:8000/wrong-path"}}
	agent.Post("/oauth/token", form).AssertStatus(400).AssertSee("invalid_target").
		AssertSee("error_description").AssertSee("Connected agents").AssertDontSee("wrong-path")
	form.Set("resource", mcpOrigin+"/mcp")
	form.Add("resource", mcpOrigin+"/mcp")
	agent.Post("/oauth/token", form).AssertStatus(400).AssertSee("invalid_request").AssertSee("once")
	form.Set("resource", mcpOrigin+"/mcp")
	form.Set("grant_type", "unknown")
	agent.Post("/oauth/token", form).AssertStatus(400).AssertSee("unsupported_grant_type")
}

func TestMCPBoardSelection(t *testing.T) {
	owner := tests.New(t, laraveltest.Env(map[string]string{"MCP_ORIGIN": mcpOrigin}))
	signIn(t, owner, "Athena")
	createTeam(t, owner, "Ithaca")
	outside := createBoard(t, owner, "blank")
	team := createTeam(t, owner, "Olympus")
	first := createBoard(t, owner, "kanban")
	second := createBoard(t, owner, "kanban")
	agent := owner.NewBrowser()
	const callback = "http://127.0.0.1:6274/oauth/callback"
	id := agent.PostJSON("/oauth/register", payload{"client_name": "Local", "redirect_uris": []string{callback}, "token_endpoint_auth_method": "none"}).AssertStatus(201).JSON[map[string]any]()["client_id"].(string)
	verifier := strings.Repeat("z", 43)
	h := sha256.Sum256([]byte(verifier))
	const scope = "board:read board:write"
	params := url.Values{"client_id": {id}, "redirect_uri": {callback}, "resource": {mcpOrigin + "/mcp"}, "response_type": {"code"}, "code_challenge_method": {"S256"}, "code_challenge": {base64.RawURLEncoding.EncodeToString(h[:])}, "scope": {scope}}
	path := "/api/agents/authorize?" + params.Encode()
	decision := payload{"memberId": team.MemberID, "approve": true, "scope": scope, "boardIds": []string{first.Board.ID, outside.Board.ID}}
	owner.PostJSON(path, decision).AssertStatus(403)
	decision["boardIds"] = []string{first.Board.ID, first.Board.ID}
	owner.PostJSON(path, decision).AssertStatus(400)
	owner.AssertDatabaseCount("mcp_grants", 0)
	decision["boardIds"] = []string{first.Board.ID, second.Board.ID}
	decision["organizationId"] = outside.OrganizationID
	owner.PostJSON(path, decision).AssertStatus(403)
	decision["organizationId"] = team.ID
	createTeam(t, owner, "Delphi")
	owner.GetJSON(path).AssertOK().AssertSee(first.Board.ID).AssertSee(second.Board.ID)
	result := owner.PostJSON(path, decision).AssertOK().JSON[map[string]string]()
	u, err := url.Parse(result["redirect"])
	if err != nil {
		t.Fatal(err)
	}
	form := url.Values{"client_id": {id}, "grant_type": {"authorization_code"}, "code": {u.Query().Get("code")}, "redirect_uri": {callback}, "resource": {mcpOrigin + "/mcp"}, "code_verifier": {verifier}}
	token := agent.Post("/oauth/token", form).AssertOK().JSON[map[string]any]()["access_token"].(string)
	client := agent.WithToken(token)
	client = client.WithHeader("Mcp-Session-Id", agentSession(t, client))
	later := createBoard(t, owner, "kanban")
	client.PostJSON("/mcp", payload{"jsonrpc": "2.0", "id": 1, "method": "tools/list"}).AssertOK().AssertSee(first.Board.ID).AssertSee(second.Board.ID).AssertDontSee(later.Board.ID)
	client.PostJSON("/mcp", agentCall("read_board", payload{})).AssertOK().AssertSee("Choose a boardId")
	client.PostJSON("/mcp", agentCall("read_board", payload{"boardId": later.Board.ID})).AssertOK().AssertSee("Item unavailable")
	client.PostJSON("/mcp", agentCall("create_card", payload{"boardId": second.Board.ID, "listId": second.Lists[0].ID, "revision": 0, "title": "Approved"})).AssertOK().AssertSee("Approved")
	client.PostJSON("/mcp", agentCall("read_board", payload{"boardId": first.Board.ID})).AssertOK().AssertDontSee("Approved")
	grants := owner.GetJSON("/api/agents").AssertOK().AssertSee("Roadmap, Roadmap").JSON[struct {
		Grants []struct {
			ID string `json:"id"`
		} `json:"grants"`
	}]()
	if _, err := db.Exec(owner.Context(), "DELETE FROM boards WHERE id=?", first.Board.ID); err != nil {
		t.Fatal(err)
	}
	read := agentCall("read_board", payload{"boardId": second.Board.ID})
	client.PostJSON("/mcp", read).AssertOK().AssertSee("Approved")
	owner.DeleteJSON("/api/agents/" + grants.Grants[0].ID).AssertStatus(204)
	client.PostJSON("/mcp", read).AssertStatus(401)
	owner.AssertDatabaseCount("mcp_grant_boards", 0)
}
