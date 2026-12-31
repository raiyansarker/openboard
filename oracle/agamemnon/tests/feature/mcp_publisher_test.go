package feature_test

import (
	"crypto/ed25519"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
	"net/url"
	"strings"
	"testing"
	"time"

	"app/services"
	"app/tests"
	"github.com/golang-jwt/jwt/v5"
	"go.laravel.com/db"
	"go.laravel.com/laraveltest"
)

func TestMCPSignedPublisher(t *testing.T) {
	const callback = "http://127.0.0.1:3456/return"
	public, private, err := ed25519.GenerateKey(rand.Reader)
	if err != nil {
		t.Fatal(err)
	}
	publishers, _ := json.Marshal(map[string]string{"Studio": base64.RawURLEncoding.EncodeToString(public)})
	owner := tests.New(t, laraveltest.Env(map[string]string{"MCP_ORIGIN": mcpOrigin, "MCP_PUBLISHERS": string(publishers), "MCP_REQUIRE_PUBLISHER": "true"}))
	signIn(t, owner, "Athena")
	team := createTeam(t, owner, "Olympus")
	board := createBoard(t, owner, "kanban")
	agent := owner.NewBrowser()
	verifier := strings.Repeat("a", 43)
	h := sha256.Sum256([]byte(verifier))
	challenge := base64.RawURLEncoding.EncodeToString(h[:])
	sign := func(patch jwt.MapClaims) string {
		t.Helper()
		claims := jwt.MapClaims{"iss": "Studio", "aud": mcpOrigin, "iat": time.Now().Unix(), "exp": time.Now().Unix() + 240, "client_name": "Planner", "redirect_uris": []string{callback}, "code_challenge": challenge}
		for key, value := range patch {
			claims[key] = value
		}
		raw, err := jwt.NewWithClaims(jwt.SigningMethodEdDSA, claims).SignedString(private)
		if err != nil {
			t.Fatal(err)
		}
		return raw
	}
	input := payload{"client_name": "Planner", "redirect_uris": []string{callback}}
	agent.PostJSON("/oauth/register", input).AssertStatus(400)
	for _, bad := range []jwt.MapClaims{
		{"iss": "Someone else"}, {"aud": "https://other.example"}, {"exp": time.Now().Unix() - 1}, {"exp": time.Now().Unix() + 3600},
		{"client_name": "Other"}, {"redirect_uris": []string{callback + "other"}}, {"code_challenge": "short"},
	} {
		input["software_statement"] = sign(bad)
		agent.PostJSON("/oauth/register", input).AssertStatus(400)
	}
	input["software_statement"] = sign(nil)
	id := agent.PostJSON("/oauth/register", input).AssertStatus(201).JSON[map[string]any]()["client_id"].(string)
	agent.PostJSON("/oauth/register", input).AssertStatus(400)
	q := url.Values{"client_id": {id}, "redirect_uri": {callback}, "resource": {mcpOrigin + "/mcp"}, "response_type": {"code"}, "code_challenge_method": {"S256"}, "code_challenge": {challenge}}
	path := "/api/agents/authorize?"
	for key, value := range map[string]string{"client_id": "unknown", "redirect_uri": callback + "other", "code_challenge": strings.Repeat("A", 43), "client_name": "Other"} {
		bad, _ := url.ParseQuery(q.Encode())
		bad.Set(key, value)
		owner.GetJSON(path + bad.Encode()).AssertStatus(400)
	}
	path += q.Encode()
	owner.GetJSON(path).AssertOK().AssertSee("Studio").AssertDontSee("publisherKey")
	decision := payload{"approve": true, "memberId": team.MemberID, "boardId": board.Board.ID, "scope": "board:read"}
	result := owner.PostJSON(path, decision).AssertOK().JSON[map[string]string]()
	owner.PostJSON(path, decision).AssertStatus(400)
	u, err := url.Parse(result["redirect"])
	if err != nil {
		t.Fatal(err)
	}
	form := url.Values{"client_id": {id}, "grant_type": {"authorization_code"}, "code": {u.Query().Get("code")}, "redirect_uri": {callback}, "resource": {mcpOrigin + "/mcp"}, "code_verifier": {verifier}}
	tokens := agent.Post("/oauth/token", form).AssertOK().JSON[map[string]any]()
	a := agent.WithToken(tokens["access_token"].(string))
	for _, name := range []string{"Other", "planner"} {
		a.PostJSON("/mcp", payload{"id": 1, "method": "initialize", "jsonrpc": "2.0", "params": payload{"clientInfo": payload{"name": name}}}).AssertOK().AssertSee("does not match")
	}
	owner.AssertDatabaseCount("mcp_sessions", 0)
	session := a.WithHeader("Mcp-Session-Id", agentSession(t, a))
	session.PostJSON("/mcp", agentCall("read_board", payload{})).AssertOK().AssertSee(board.Board.ID)
	owner.GetJSON("/api/agents").AssertOK().AssertSee("Studio").AssertDontSee("publisherKey")
	delete(services.From(owner.Context()).Publishers, "Studio")
	session.PostJSON("/mcp", agentCall("read_board", payload{})).AssertStatus(401)
	agent.Post("/oauth/token", url.Values{"client_id": {id}, "grant_type": {"refresh_token"}, "resource": {mcpOrigin + "/mcp"}, "refresh_token": {tokens["refresh_token"].(string)}}).AssertStatus(400)
	if _, err := db.Exec(owner.Context(), "DELETE FROM mcp_clients WHERE id=?", id); err != nil {
		t.Fatal(err)
	}
	owner.AssertDatabaseCount("mcp_grants", 0)
	owner.AssertDatabaseCount("mcp_sessions", 0)
}
