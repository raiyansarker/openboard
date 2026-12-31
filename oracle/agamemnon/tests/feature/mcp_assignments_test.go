package feature_test

import (
	"testing"

	"app/tests"
	"go.laravel.com/db"
)

func TestMCPAssignmentRequiresOneHumanDecision(t *testing.T) {
	owner := tests.New(t)
	signIn(t, owner, "Athena")
	team := createTeam(t, owner, "Olympus")
	peer, member := join(t, owner, team, "Hera", "member")
	board := createBoard(t, owner, "kanban")
	path := "/api/boards/" + board.Board.ID
	card := owner.PostJSON(path, payload{"type": "card.create", "title": "Review", "listId": board.Lists[0].ID, "assigneeId": team.MemberID}).AssertOK().JSON[frame]().Change.Card
	a, grant := agentGrant(t, owner, team.MemberID, board.Board.ID)
	session := a.WithHeader("Mcp-Session-Id", agentSession(t, a))
	tools := payload{"id": 1, "jsonrpc": "2.0", "method": "tools/list"}
	args := payload{"id": card.ID, "version": 1, "assigneeId": member.MemberID}
	propose := agentCall("request_assignment", args)
	session.PostJSON("/mcp", tools).AssertOK().AssertDontSee("request_assignment").AssertDontSee("list_assignees")
	session.PostJSON("/mcp", propose).AssertOK().AssertSee("isError")
	if _, err := db.Exec(owner.Context(), "UPDATE mcp_grants SET can_assign=1 WHERE id=?", grant); err != nil {
		t.Fatal(err)
	}
	session.PostJSON("/mcp", tools).AssertOK().AssertSee("request_assignment").AssertSee("list_assignees").AssertDontSee("delete_card")
	session.PostJSON("/mcp", agentCall("list_assignees", payload{})).AssertOK().AssertSee(member.MemberID).AssertDontSee("@")
	session.PostJSON("/mcp", agentCall("claim_card", payload{"id": card.ID, "version": 1})).AssertOK().AssertSee("isError")
	session.PostJSON("/mcp", agentCall("request_assignment", payload{"id": card.ID, "version": 1, "assigneeId": board.Board.ID})).AssertOK().AssertSee("isError")
	session.PostJSON("/mcp", agentCall("request_assignment", payload{"id": card.ID, "version": 1, "assigneeId": member.MemberID, "approve": true})).AssertOK().AssertSee("isError")
	request := func() string {
		t.Helper()
		session.PostJSON("/mcp", propose).AssertOK().AssertSee("reviewUrl").AssertSee("pending")
		id, err := db.SelectOne[string](owner.Context(), "SELECT id FROM mcp_assignments")
		if err != nil {
			t.Fatal(err)
		}
		owner.GetJSON("/api/agents").AssertOK().AssertSee(id).AssertSee("Review").AssertSee(member.MemberID).AssertSee("Hera").AssertSee("Athena")
		peer.GetJSON("/api/agents").AssertOK().AssertDontSee(id)
		owner.AssertDatabaseCount("mcp_changes", 0)
		owner.AssertDatabaseHas("cards", db.Values{"id": card.ID, "assignee_id": team.MemberID, "version": 1})
		return "/api/agents/assignments/" + id
	}
	url := request()
	approve := payload{"approve": true}
	session.PostJSON("/mcp", propose).AssertOK().AssertSee("isError")
	peer.PostJSON(url, approve).AssertStatus(404)
	owner.NewBrowser().PostJSON(url, approve).AssertStatus(401)
	owner.PostJSON(url, payload{"approve": false}).AssertNoContent()
	owner.PostJSON(url, approve).AssertStatus(404)
	url = request()
	owner.PostJSON(url, approve).AssertNoContent()
	owner.PostJSON(url, approve).AssertStatus(404)
	owner.AssertDatabaseHas("cards", db.Values{"id": card.ID, "assignee_id": member.MemberID, "version": 2})
	owner.AssertDatabaseCount("board_events", 2)
	owner.AssertDatabaseCount("mcp_assignments", 0)
	owner.AssertDatabaseCount("mcp_changes", 1)
	owner.AssertDatabaseHas("mcp_changes", db.Values{"tool": "assign_card", "member_id": team.MemberID, "revision": 2})
	owner.AssertDatabaseCount("notifications", 1)
}

func TestMCPPreservesMultipleAssignees(t *testing.T) {
	owner := tests.New(t)
	signIn(t, owner, "Athena")
	team := createTeam(t, owner, "Olympus")
	_, peer := join(t, owner, team, "Hera", "member")
	_, target := join(t, owner, team, "Apollo", "member")
	board := createBoard(t, owner, "kanban")
	path := "/api/boards/" + board.Board.ID
	ids := []string{team.MemberID, peer.MemberID}
	card := owner.PostJSON(path, payload{"type": "card.create", "listId": board.Lists[0].ID, "title": "Shared", "assigneeIds": ids}).AssertOK().JSON[frame]().Change.Card
	a, grant := agentGrant(t, owner, team.MemberID, board.Board.ID)
	if _, err := db.Exec(owner.Context(), "UPDATE mcp_grants SET can_assign=1 WHERE id=?", grant); err != nil {
		t.Fatal(err)
	}
	session := a.WithHeader("Mcp-Session-Id", agentSession(t, a))
	shared := payload{"id": card.ID, "assigneeId": ids[0], "assigneeIds": ids}
	result := func(data payload) payload {
		return payload{"result": payload{"structuredContent": data}}
	}
	session.PostJSON("/mcp", agentCall("read_board", payload{})).AssertOK().AssertJSON(result(payload{"cards": []payload{shared}}))
	session.PostJSON("/mcp", agentCall("read_card", payload{"id": card.ID})).AssertOK().AssertJSON(result(shared))
	session.PostJSON("/mcp", agentCall("find_available_work", payload{})).AssertOK().AssertDontSee(card.ID)
	session.PostJSON("/mcp", agentCall("claim_card", payload{"id": card.ID, "version": 1})).AssertOK().AssertSee("isError")
	session.PostJSON("/mcp", agentCall("request_assignment", payload{"id": card.ID, "version": 1, "assigneeId": target.MemberID})).AssertOK().AssertSee("isError")
	session.PostJSON("/mcp", agentCall("update_card", payload{"id": card.ID, "version": 1, "assigneeIds": []string{target.MemberID}})).AssertOK().AssertSee("isError")
	owner.AssertDatabaseCount("mcp_assignments", 0)
	owner.AssertDatabaseCount("mcp_changes", 0)
	session.PostJSON("/mcp", agentCall("update_card", payload{"id": card.ID, "version": 1, "title": "Reviewed"})).AssertOK().AssertJSON(result(payload{"card": shared, "revision": 2}))
	owner.GetJSON(path).AssertOK().AssertJSON(payload{"cards": []payload{{"id": card.ID, "title": "Reviewed", "assigneeIds": ids}}})
}

func TestMCPAssignmentInvalidation(t *testing.T) {
	for _, cause := range []string{"card", "assignee", "role", "scope", "expiry", "disconnect", "session"} {
		t.Run(cause, func(t *testing.T) {
			c := tests.New(t)
			signIn(t, c, "Athena")
			team := createTeam(t, c, "Olympus")
			_, target := join(t, c, team, "Hera", "member")
			b := createBoard(t, c, "kanban")
			path := "/api/boards/" + b.Board.ID
			card := c.PostJSON(path, payload{"type": "card.create", "title": "Open", "listId": b.Lists[0].ID}).AssertOK().JSON[frame]().Change.Card
			a, grant := agentGrant(t, c, team.MemberID, b.Board.ID)
			exec := func(sql string) {
				t.Helper()
				if _, err := db.Exec(c.Context(), sql); err != nil {
					t.Fatal(err)
				}
			}
			exec("UPDATE mcp_grants SET can_assign=1")
			session := a.WithHeader("Mcp-Session-Id", agentSession(t, a))
			session.PostJSON("/mcp", agentCall("request_assignment", payload{"id": card.ID, "version": 1, "assigneeId": target.MemberID})).AssertOK().AssertSee("pending")
			id, err := db.SelectOne[string](c.Context(), "SELECT id FROM mcp_assignments")
			if err != nil {
				t.Fatal(err)
			}
			member := "/api/organizations/" + team.ID + "/members/" + target.MemberID
			switch cause {
			case "card":
				c.PostJSON(path, patch(card, payload{"title": "Changed"})).AssertOK()
			case "assignee":
				c.DeleteJSON(member).AssertNoContent()
			case "role":
				c.PatchJSON(member, payload{"role": "admin"}).AssertNoContent()
			case "scope":
				exec("UPDATE mcp_grants SET can_assign=0")
				exec("UPDATE mcp_grants SET can_assign=1")
			case "expiry":
				exec("UPDATE mcp_assignments SET expires_at=unixepoch()-1")
			case "disconnect":
				c.DeleteJSON("/api/agents/" + grant).AssertNoContent()
			case "session":
				session.DeleteJSON("/mcp").AssertNoContent()
			}
			c.GetJSON("/api/agents").AssertOK().AssertDontSee(id)
			c.PostJSON("/api/agents/assignments/"+id, payload{"approve": true}).AssertStatus(404)
			c.AssertDatabaseHas("cards", db.Values{"id": card.ID, "assignee_id": nil})
			c.AssertDatabaseCount("mcp_changes", 0)
		})
	}
}
