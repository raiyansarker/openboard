package feature_test

import (
	"testing"

	"app/tests"
	"go.laravel.com/db"
	"go.laravel.com/laraveltest"
)

func TestMCPDisableAndRecoveryKeepsHumanCollaboration(t *testing.T) {
	c, base := tests.Server(t, laraveltest.Env(map[string]string{"MCP_ORIGIN": mcpOrigin}))
	signIn(t, c, "Athena")
	team := createTeam(t, c, "Olympus")
	peer, target := join(t, c, team, "Hera", "member")
	board := createBoard(t, c, "kanban")
	path := "/api/boards/" + board.Board.ID
	a, grant := agentGrant(t, c, team.MemberID, board.Board.ID)
	if _, err := db.Exec(c.Context(), "UPDATE mcp_grants SET can_assign=1 WHERE id=?", grant); err != nil {
		t.Fatal(err)
	}
	agent := a.WithHeader("Mcp-Session-Id", agentSession(t, a))
	agent.PostJSON("/mcp", agentCall("create_card", payload{"listId": board.Lists[0].ID, "title": "Agent draft", "revision": 0})).AssertOK().AssertSee("Agent draft")
	id, err := db.SelectOne[string](c.Context(), "SELECT id FROM cards WHERE board_id=?", board.Board.ID)
	if err != nil {
		t.Fatal(err)
	}
	agent.PostJSON("/mcp", agentCall("request_assignment", payload{"id": id, "version": 1, "assigneeId": target.MemberID})).AssertOK().AssertSee("pending")
	conn := connect(t, peer, base, path+"/live?since=1")
	readFrame(t, conn, "access")
	if snapshot := readFrame(t, conn, "presence"); len(snapshot.Agents) != 1 || len(snapshot.People) != 1 {
		t.Fatalf("expected active agent and viewer %+v", snapshot)
	}
	readFrame(t, conn, "ready")
	c.Command("mcp:access status").AssertSuccessful()
	c.Command("mcp:access disable").AssertSuccessful()
	c.AssertDatabaseCount("mcp_grants", 0)
	c.AssertDatabaseCount("mcp_sessions", 0)
	c.AssertDatabaseCount("mcp_assignments", 0)
	c.AssertDatabaseCount("mcp_changes", 1)
	c.GetJSON("/api/agents").AssertOK().AssertSee("Agent draft").AssertDontSee(mcpOrigin + "/mcp")
	c.GetJSON("/.well-known/oauth-authorization-server").AssertStatus(404)
	c.PostJSON("/oauth/register", payload{"client_name": "Local", "redirect_uris": []string{"http://127.0.0.1:4567"}}).AssertStatus(404)
	agent.PostJSON("/mcp", agentCall("read_board", payload{})).AssertStatus(404)
	c.PostJSON(path, payload{"type": "card.update", "id": id, "version": 1, "fields": payload{"title": "Human edit"}}).AssertOK()
	if snapshot := readFrame(t, conn, "presence"); len(snapshot.Agents) != 0 || len(snapshot.People) != 1 {
		t.Fatalf("incorrect attendance after shutdown %+v", snapshot)
	}
	if event := readFrame(t, conn, "change"); event.Change.Card.Title != "Human edit" || event.Board.Revision != 2 {
		t.Fatalf("human collaboration did not survive shutdown %+v", event)
	}
	c.Command("mcp:access enable").AssertSuccessful()
	agent.PostJSON("/mcp", agentCall("read_board", payload{})).AssertStatus(401)
	fresh, _ := agentGrant(t, c, team.MemberID, board.Board.ID)
	fresh.WithHeader("Mcp-Session-Id", agentSession(t, fresh)).PostJSON("/mcp", agentCall("read_board", payload{})).AssertOK().AssertSee("Human edit")
}

func TestMCPArchiveBoundary(t *testing.T) {
	c := tests.New(t)
	signIn(t, c, "Athena")
	team := createTeam(t, c, "Olympus")
	b := createBoard(t, c, "kanban")
	path := "/api/boards/" + b.Board.ID
	card := c.PostJSON(path, payload{"type": "card.create", "listId": b.Lists[0].ID, "title": "Archived plan"}).AssertOK().JSON[frame]().Change.Card
	c.PostJSON(path, patch(card, payload{"completed": true})).AssertOK()
	c.PostJSON(path, payload{"type": "list.archive-completed", "id": b.Lists[0].ID}).AssertOK()
	agent, grant := agentGrant(t, c, team.MemberID, b.Board.ID)
	if _, err := db.Exec(c.Context(), "UPDATE mcp_grants SET can_comment=1 WHERE id=?", grant); err != nil {
		t.Fatal(err)
	}
	session := agent.WithHeader("Mcp-Session-Id", agentSession(t, agent))
	session.PostJSON("/mcp", agentCall("search_cards", payload{"query": "Archived"})).AssertOK().AssertDontSee(card.ID)
	session.PostJSON("/mcp", agentCall("read_card", payload{"id": card.ID})).AssertOK().AssertSee("isError").AssertDontSee("Archived plan")
	session.PostJSON("/mcp", agentCall("update_card", payload{"id": card.ID, "version": 3, "title": "New"})).AssertOK().AssertSee("isError")
	session.PostJSON("/mcp", agentCall("post_comment", payload{"id": card.ID, "revision": 3, "text": "New"})).AssertOK().AssertSee("isError")
	c.AssertDatabaseCount("mcp_changes", 0)
	c.AssertDatabaseCount("mcp_pending", 0)
}

func TestMCPArchivedPrerequisite(t *testing.T) {
	owner := tests.New(t)
	signIn(t, owner, "Athena")
	team := createTeam(t, owner, "Olympus")
	b := createBoard(t, owner, "kanban")
	path := "/api/boards/" + b.Board.ID
	task := newCard(t, owner, path, b.Lists[0].ID)
	other := newCard(t, owner, path, task.ListID)
	prerequisite := newCard(t, owner, path, task.ListID)
	agent, grant := agentGrant(t, owner, team.MemberID, b.Board.ID)
	if _, err := db.Exec(owner.Context(), "UPDATE mcp_grants SET can_comment=1,can_assign=1 WHERE id=?", grant); err != nil {
		t.Fatal(err)
	}
	session := agent.WithHeader("Mcp-Session-Id", agentSession(t, agent))
	report := func(id string, revision int) payload {
		return agentCall("report_blocker", payload{"id": id, "blockerId": prerequisite.ID, "revision": revision, "reason": "Needs review", "resolver": "Lead"})
	}
	session.PostJSON("/mcp", report(task.ID, 3)).AssertOK().AssertSee("commentId")
	archived := owner.PostJSON(path, payload{"type": "card.archive", "id": prerequisite.ID, "version": prerequisite.Version}).AssertOK().JSON[frame]().Change.Card
	available := agentCall("find_available_work", payload{})
	read := agentCall("read_card", payload{"id": task.ID})
	session.PostJSON("/mcp", available).AssertOK().AssertSee(task.ID).AssertDontSee(prerequisite.ID)
	session.PostJSON("/mcp", read).AssertOK().AssertSee(task.ID).AssertDontSee(prerequisite.ID)
	session.PostJSON("/mcp", agentCall("read_board", payload{})).AssertOK().AssertDontSee(prerequisite.ID)
	session.PostJSON("/mcp", agentCall("claim_card", payload{"id": archived.ID, "version": archived.Version})).AssertOK().AssertSee("isError")
	session.PostJSON("/mcp", agentCall("request_assignment", payload{"id": archived.ID, "version": archived.Version, "assigneeId": team.MemberID})).AssertOK().AssertSee("isError")
	session.PostJSON("/mcp", agentCall("move_card", payload{"id": task.ID, "listId": task.ListID, "beforeId": archived.ID, "revision": 5})).AssertOK().AssertSee("isError")
	session.PostJSON("/mcp", report(other.ID, 5)).AssertOK().AssertSee("isError")
	owner.AssertDatabaseCount("mcp_assignments", 0)
	owner.AssertDatabaseCount("mcp_pending", 0)
	owner.AssertDatabaseCount("mcp_changes", 1)
	owner.AssertDatabaseHas("boards", db.Values{"id": b.Board.ID, "revision": 5})

	owner.PostJSON(path, payload{"type": "card.restore", "id": archived.ID, "version": archived.Version}).AssertOK()
	session.PostJSON("/mcp", available).AssertOK().AssertDontSee(task.ID).AssertSee(prerequisite.ID)
	session.PostJSON("/mcp", read).AssertOK().AssertSee(prerequisite.ID)
}

func TestMCPAuditAccessAndRetention(t *testing.T) {
	owner := tests.New(t)
	signIn(t, owner, "Athena")
	team := createTeam(t, owner, "Olympus")
	approver, member := join(t, owner, team, "Hera", "member")
	b := createBoard(t, owner, "kanban")
	client, grant := agentGrant(t, owner, member.MemberID, b.Board.ID)
	session := client.WithHeader("Mcp-Session-Id", agentSession(t, client))
	for revision := range 21 {
		session.PostJSON("/mcp", agentCall("create_card", payload{
			"listId": b.Lists[0].ID, "revision": revision, "title": "Delegated task",
		})).AssertOK().AssertDontSee("isError")
	}
	approver.DeleteJSON("/api/agents/" + grant).AssertNoContent()
	another := createBoard(t, owner, "kanban")
	second, _ := agentGrant(t, owner, member.MemberID, another.Board.ID)
	second.WithHeader("Mcp-Session-Id", agentSession(t, second)).PostJSON("/mcp", agentCall("create_card", payload{
		"listId": another.Lists[0].ID, "revision": 0, "title": "Delegated task on a new board",
	})).AssertOK().AssertDontSee("isError")
	// Force a tie down to the second. Revision 1 on a different board was the last change.
	if _, err := db.Exec(owner.Context(), "UPDATE mcp_changes SET created_at=unixepoch() WHERE member_id=?", member.MemberID); err != nil {
		t.Fatal(err)
	}
	changes := approver.GetJSON("/api/agents").AssertOK().JSON[struct {
		Changes []struct {
			BoardID  string `json:"boardId"`
			Revision int    `json:"revision"`
		} `json:"changes"`
	}]().Changes
	if len(changes) != 20 || changes[0].BoardID != another.Board.ID || changes[0].Revision != 1 ||
		changes[1].Revision != 21 || changes[19].Revision != 3 {
		t.Fatalf("wrong change history after disconnect: %+v", changes)
	}
	owner.GetJSON("/api/agents").AssertOK().AssertDontSee("Delegated task")
	owner.DeleteJSON("/api/organizations/" + team.ID + "/members/" + member.MemberID).AssertNoContent()
	approver.GetJSON("/api/agents").AssertOK().AssertDontSee("Delegated task")
	owner.AssertDatabaseCount("mcp_changes", 22)
	owner.PostJSON("/api/boards/"+another.Board.ID, payload{"type": "board.delete"}).AssertOK()
	owner.AssertDatabaseCount("mcp_changes", 21)
	owner.PostJSON("/api/boards/"+b.Board.ID, payload{"type": "board.delete"}).AssertOK()
	owner.AssertDatabaseCount("mcp_changes", 0)
}
