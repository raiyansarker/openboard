package agents

import (
	"context"

	"app/handlers/boards"
	"app/models"
	"app/services"
	"go.laravel.com/db"
	"go.laravel.com/web"
)

type assignment struct {
	ID           string  `json:"id"`
	GrantID      string  `json:"grantId"`
	SessionID    string  `json:"-"`
	MemberID     string  `json:"-"`
	Client       string  `json:"client"`
	Publisher    string  `json:"publisher,omitempty"`
	PublisherKey string  `json:"-"`
	Organization string  `json:"organization"`
	BoardID      string  `json:"boardId"`
	Board        string  `json:"board"`
	CardID       string  `json:"cardId"`
	Card         string  `json:"card"`
	Version      int64   `json:"version"`
	PreviousID   *string `json:"previousId"`
	Previous     string  `json:"previous"`
	AssigneeID   string  `json:"assigneeId"`
	Assignee     string  `json:"assignee"`
	ExpiresAt    int64   `json:"expiresAt"`
}

// Never accept the contents of an approval from the browser. The exact same
// projection guards the preview and the final transaction.
func assignments(ctx context.Context, r *web.Request, id string) ([]assignment, error) {
	base := origin(ctx)
	if base == "" {
		return []assignment{}, nil
	}
	rows, err := db.Select[assignment](ctx, `SELECT a.id,g.id AS grant_id,a.session_id,g.member_id,g.client,
 coalesce(app.publisher,'') AS publisher,coalesce(app.publisher_key,'') AS publisher_key,
 o.name AS organization,b.id AS board_id,b.title AS board,c.id AS card_id,c.title AS card,
 a.version,a.previous_id,a.assignee_id,a.expires_at,
 CASE WHEN previous.id IS NULL THEN 'Former member'
  WHEN trim(previous.name)='' OR lower(trim(previous.name))=lower(previous.email) THEN 'Member'
  ELSE previous.name END AS previous,
 CASE WHEN trim(target.name)='' OR lower(trim(target.name))=lower(target.email) THEN 'Member'
  ELSE target.name END AS assignee
 FROM mcp_assignments a JOIN mcp_sessions s ON s.id=a.session_id
 JOIN mcp_grants g ON g.id=s.grant_id JOIN mcp_clients app ON app.id=g.client_id AND app.name=g.client
 JOIN memberships m ON m.id=g.member_id JOIN users u ON u.id=m.user_id AND u.email=g.email
 JOIN organizations o ON o.id=m.organization_id
 JOIN mcp_grant_boards gb ON gb.grant_id=g.id JOIN boards b ON b.id=gb.board_id AND b.organization_id=o.id AND b.revision=a.revision
 JOIN cards c ON c.board_id=b.id AND c.id=a.card_id AND c.version=a.version AND c.assignee_id IS a.previous_id
 JOIN memberships dest ON dest.organization_id=o.id AND dest.id=a.assignee_id
 JOIN users target ON target.id=dest.user_id
 LEFT JOIN memberships prior ON prior.id=a.previous_id AND prior.organization_id=o.id
 LEFT JOIN users previous ON previous.id=prior.user_id
 WHERE u.id=? AND (?='' OR a.id=?) AND g.scope=? AND g.can_assign=1 AND g.resource=?
 AND min(a.expires_at,g.access_until,g.expires_at,s.session_until)>unixepoch() AND c.completed=0 AND c.archived_at IS NULL
 ORDER BY a.expires_at,a.id`, models.CurrentUser(r).ID, id, id, edit, base+"/mcp")
	if err != nil {
		return nil, err
	}
	out := make([]assignment, 0, len(rows))
	for _, row := range rows {
		if (registration{Publisher: row.Publisher, PublisherKey: row.PublisherKey}).trusted(r) {
			out = append(out, row)
		}
	}
	return out, nil
}

func DecideAssignment(r *web.Request) *web.Response {
	decision, err := r.JSON[struct {
		Approve *bool `json:"approve"`
	}]()
	if err != nil || decision.Approve == nil {
		return failure(400, "Choose whether to approve this assignment.")
	}
	var board string
	err = db.Transaction(r, func(ctx context.Context) error {
		rows, err := assignments(ctx, r, r.PathValue("request"))
		if err != nil {
			return err
		}
		if len(rows) != 1 {
			return web.Errorf(404, "This request is no longer available. Refresh your connections.")
		}
		a := rows[0]
		if _, err := db.SelectOne[string](ctx, "DELETE FROM mcp_assignments WHERE id=? AND expires_at>unixepoch() RETURNING id", a.ID); err != nil {
			return err
		}
		if !*decision.Approve {
			return nil
		}
		revision, err := boards.ConfirmAgentAssignment(ctx, a.MemberID, a.BoardID, a.CardID, a.AssigneeID, a.Version)
		if err != nil {
			return err
		}
		if _, err = db.Exec(ctx, `INSERT INTO mcp_changes(board_id,revision,member_id,client,tool,card_id)
 VALUES(?,?,?,?,'assign_card',?)`, a.BoardID, revision, a.MemberID, a.Client, a.CardID); err != nil {
			return err
		}
		if _, err = db.SelectOne[string](ctx, `UPDATE mcp_sessions SET action='coordinating',activity_tool='assign_card',activity_board=?,card_id=?,expires_at=unixepoch()+12
 WHERE id=? AND session_until>unixepoch() AND ?>unixepoch() RETURNING id`, a.BoardID, a.CardID, a.SessionID, a.ExpiresAt); err != nil {
			return err
		}
		board = a.BoardID
		_, err = db.SelectOne[string](ctx, `UPDATE mcp_grants SET last_used_at=unixepoch()
 WHERE id=? AND min(access_until,expires_at)>unixepoch() RETURNING id`, a.GrantID)
		return err
	})
	if db.IsNotFound(err) {
		return failure(409, "The assignment changed or expired. Request a new preview.")
	}
	if err != nil {
		return web.Fail(err)
	}
	if board != "" {
		services.From(r).Live.Notify(board)
	}
	return web.NoContent()
}
