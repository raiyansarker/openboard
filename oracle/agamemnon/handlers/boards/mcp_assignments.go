package boards

import (
	"context"
	"encoding/json"

	"app/policies"
	"app/services"
	"go.laravel.com/auth"
	"go.laravel.com/db"
	"go.laravel.com/str"
	"go.laravel.com/web"
)

func agentAssignees(ctx context.Context, b Board, input object) (AgentResult, error) {
	var offset int
	if !input.optional("offset", &offset) || offset < 0 || len(input) > 0 {
		return AgentResult{}, web.Errorf(400, "Supply a nonnegative offset.")
	}
	type choice struct {
		ID   string `json:"id"`
		Name string `json:"name"`
	}
	members, err := db.Select[choice](ctx, `SELECT m.id,CASE WHEN trim(u.name)='' OR lower(trim(u.name))=lower(u.email)
 THEN 'Member' ELSE substr(trim(u.name),1,80) END AS name
 FROM memberships m JOIN users u ON u.id=m.user_id WHERE m.organization_id=? ORDER BY name,m.id LIMIT 51 OFFSET ?`, b.OrganizationID, offset)
	if err != nil {
		return AgentResult{}, err
	}
	if members == nil {
		members = []choice{}
	}
	page := map[string]any{"members": members}
	if len(members) > 50 {
		page["members"] = members[:50]
		page["nextOffset"] = offset + 50
	}
	return AgentResult{Value: page, Action: "viewing"}, nil
}

func proposeAssignment(ctx context.Context, b Board, session string, input object) (AgentResult, error) {
	var id, target string
	var version int64
	if !input.id("id", &id) || !input.id("assigneeId", &target) || !input.read("version", &version) || version < 1 || len(input) != 0 {
		return AgentResult{}, web.Errorf(400, "Supply a card ID, current version and assignee ID.")
	}
	if err := auth.Authorize(ctx, policies.ChangeBoard(b.actor(), b.OrganizationID, "card.update")); err != nil {
		return AgentResult{}, err
	}
	if err := checkAssignee(ctx, b.OrganizationID, &target); err != nil {
		return AgentResult{}, err
	}
	if _, err := db.Exec(ctx, "DELETE FROM mcp_assignments WHERE expires_at<=unixepoch()"); err != nil {
		return AgentResult{}, err
	}
	request := str.ULID()
	expiry, err := db.SelectOne[int64](ctx, `INSERT INTO mcp_assignments(id,session_id,card_id,previous_id,assignee_id,version,revision,expires_at)
 SELECT ?,s.id,c.id,c.assignee_id,?,c.version,b.revision,min(unixepoch()+300,g.access_until,g.expires_at,s.session_until)
 FROM mcp_sessions s JOIN mcp_grants g ON g.id=s.grant_id JOIN mcp_grant_boards gb ON gb.grant_id=g.id JOIN boards b ON b.id=gb.board_id
 JOIN cards c ON c.board_id=b.id
 WHERE s.id=? AND g.member_id=? AND b.id=? AND g.can_assign=1 AND c.id=? AND c.version=? AND c.completed=0 AND c.archived_at IS NULL
 AND json_array_length(c.assignee_ids)<=1 AND c.assignee_id IS NOT ? AND NOT EXISTS(SELECT 1`+openBlockers+`)
 AND (SELECT count(*) FROM mcp_assignments WHERE session_id=s.id)<20
 ON CONFLICT(session_id,card_id) DO NOTHING RETURNING expires_at`, request, target, session, b.MemberID, b.ID, id, version, target)
	if db.IsNotFound(err) {
		return AgentResult{}, web.Errorf(409, "Check the card version, assignee, blockers and pending requests before requesting assignment.")
	}
	if err != nil {
		return AgentResult{}, err
	}
	s := services.From(ctx)
	base := s.Frontend
	if base == "" {
		base = s.MCPOrigin
	}
	return AgentResult{Action: "coordinating", CardID: id, Value: map[string]any{"status": "pending", "requestId": request, "expiresAt": expiry, "reviewUrl": base + "/settings/agents?review=" + request}}, nil
}

// ConfirmAgentAssignment runs in the browser approval transaction. Use the
// normal board policy, version guard, event and assignment notification.
func ConfirmAgentAssignment(ctx context.Context, member, boardID, cardID, assignee string, version int64) (int64, error) {
	b, err := db.SelectOne[Board](ctx, `SELECT b.*,m.id AS member_id,m.user_id AS viewer_id,m.role
 FROM boards b JOIN memberships m ON m.organization_id=b.organization_id
 JOIN cards c ON c.board_id=b.id WHERE m.id=? AND b.id=? AND c.id=? AND c.completed=0 AND c.archived_at IS NULL
 AND NOT EXISTS(SELECT 1`+openBlockers+`)`, member, boardID, cardID)
	if err != nil {
		return 0, err
	}
	target, err := json.Marshal(assignee)
	if err != nil {
		return 0, err
	}
	saved, err := apply(ctx, b, command{Type: "card.update", ID: cardID, Version: version, Fields: object{"assigneeId": target}, inboxes: inboxes{}}, nil)
	return saved.Board.Revision, err
}
