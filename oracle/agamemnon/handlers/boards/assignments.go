package boards

import (
	"context"

	"app/models"
	"app/policies"
	"go.laravel.com/auth"
	"go.laravel.com/db"
	"go.laravel.com/web"
)

type BoardSummary struct {
	ID    string `json:"id"`
	Title string `json:"title"`
}

type AssignedCard struct {
	ID        string  `json:"id"`
	Title     string  `json:"title"`
	DueDate   *string `json:"dueDate"`
	Completed bool    `json:"completed"`
	Version   int64   `json:"version"`
	BoardID   string  `json:"boardId"`
	Board     string  `json:"board"`
	List      string  `json:"list"`
	Color     string  `json:"color"`
}

type Work struct {
	OrganizationID string         `json:"organizationId"`
	MemberID       string         `json:"memberId"`
	Boards         []BoardSummary `json:"boards"`
	Cards          []AssignedCard `json:"cards"`
}

// My work is tied to the selected session. The optional organization guard
// only detects stale tabs. It cannot select a different person's work.
func MyWork(r *web.Request) *web.Response {
	if r.URL.Query().Has("memberId") {
		return problem(400, "The current account determines whose work is shown.")
	}
	var work Work
	err := db.Transaction(r, func(ctx context.Context) error {
		me, err := directory(ctx, r)
		if err != nil {
			return err
		}
		work.MemberID, work.OrganizationID = me.ID, me.OrganizationID
		work.Boards, err = db.Select[BoardSummary](ctx, `SELECT id,title FROM boards WHERE organization_id=? AND assignee_id=?
            ORDER BY title COLLATE NOCASE,id`, me.OrganizationID, me.ID)
		if err != nil {
			return err
		}
		work.Cards, err = assignedCards(ctx, me, false)
		return err
	})
	return result(work, err)
}

func OpenAssignments(r *web.Request) *web.Response {
	var cards []AssignedCard
	err := db.Transaction(r, func(ctx context.Context) error {
		viewer, err := directory(ctx, r)
		if err != nil {
			return err
		}
		member, err := db.SelectOne[models.Membership](ctx, `SELECT id,user_id,organization_id,role FROM memberships
            WHERE id=? AND organization_id=? AND organization_id=?`, r.PathValue("member"), r.PathValue("organization"), viewer.OrganizationID)
		if err != nil {
			return err
		}
		if err := auth.Authorize(ctx, policies.ViewOpenAssignments(viewer, member)); err != nil {
			return err
		}
		cards, err = assignedCards(ctx, member, true)
		return err
	})
	return result(cards, err)
}

// FormerCards lists the work a departure left behind. A card keeps the
// membership it was given to, and no membership answers to it any more, so the
// set belongs to the organization rather than to a person: an owner reviews it
// and reassigns each card deliberately.
func FormerCards(r *web.Request) *web.Response {
	var cards []AssignedCard
	err := db.Transaction(r, func(ctx context.Context) error {
		viewer, err := directory(ctx, r)
		if err != nil {
			return err
		}
		if err := auth.Authorize(ctx, policies.ViewOrganization(viewer)); err != nil {
			return err
		}
		cards, err = db.Select[AssignedCard](ctx, `SELECT c.id,c.title,c.due_date,c.completed,c.version,
            b.id AS board_id,b.title AS board,l.title AS list,l.color
            FROM cards c JOIN boards b ON b.id=c.board_id
            JOIN lists l ON l.board_id=b.id AND l.id=c.list_id
            WHERE c.archived_at IS NULL AND c.completed=0 AND b.organization_id=? AND EXISTS (SELECT 1 FROM json_each(c.assignee_ids) a
            WHERE NOT EXISTS (SELECT 1 FROM memberships m WHERE m.id=a.value AND m.organization_id=b.organization_id))
            ORDER BY b.title COLLATE NOCASE,b.id,l.position,c.position,c.id`, viewer.OrganizationID)
		return err
	})
	return result(cards, err)
}

func assignedCards(ctx context.Context, member models.Membership, openOnly bool) ([]AssignedCard, error) {
	return db.Select[AssignedCard](ctx, `SELECT c.id,c.title,c.due_date,c.completed,c.version,b.id AS board_id,
        b.title AS board,l.title AS list,l.color
        FROM cards c JOIN boards b ON b.id=c.board_id
        JOIN lists l ON l.board_id=b.id AND l.id=c.list_id
        WHERE c.archived_at IS NULL AND ? IN (SELECT value FROM json_each(c.assignee_ids)) AND b.organization_id=? AND (NOT ? OR c.completed=0)
        ORDER BY c.completed,c.due_date IS NULL,c.due_date,b.title COLLATE NOCASE,b.id,l.position,c.position,c.id`,
		member.ID, member.OrganizationID, openOnly)
}
