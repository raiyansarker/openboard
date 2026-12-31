package boards

import (
	"context"
	"strings"

	"go.laravel.com/date"
	"go.laravel.com/db"
	"go.laravel.com/str"
	"go.laravel.com/web"
)

type Label struct {
	Name  string `json:"name"`
	Color string `json:"color"`
}

type CheckItem struct {
	ID   string `json:"id"`
	Text string `json:"text"`
	Done bool   `json:"done"`
}

type Card struct {
	ID               string               `json:"id"`
	BoardID          string               `json:"boardId"`
	ListID           string               `json:"listId"`
	Position         string               `json:"position"`
	Version          int64                `json:"version"`
	Title            string               `json:"title"`
	Description      string               `json:"description"`
	DescriptionDoc   *db.JSON[Document]   `json:"descriptionDoc"`
	CommentCount     int                  `json:"commentCount"`
	CommentsRevision int64                `json:"commentsRevision"`
	Labels           db.JSON[[]Label]     `json:"labels"`
	Cover            *string              `json:"cover"`
	PhotoCover       *string              `json:"photoCover"`
	DueDate          *string              `json:"dueDate"`
	AssigneeIDs      db.JSON[[]string]    `json:"assigneeIds"`
	AssigneeID       *string              `json:"assigneeId"`
	CompletedAt      *int64               `json:"completedAt,omitempty"`
	ArchivedAt       *int64               `json:"archivedAt,omitempty"`
	Completed        bool                 `json:"completed"`
	Checklist        db.JSON[[]CheckItem] `json:"checklist"`
}

func checkAssignee(ctx context.Context, team string, id *string) error {
	if id == nil {
		return nil
	}
	*id = strings.ToLower(*id)
	member, err := db.SelectOne[bool](ctx, "SELECT EXISTS(SELECT 1 FROM memberships WHERE organization_id=? AND id=?)", team, *id)
	if err != nil {
		return err
	}
	if !member {
		return web.Errorf(409, "That person is not a current member of this organization.")
	}
	return nil
}

func addedAssignees(previous, card Card) []string {
	known := make(map[string]bool, len(previous.AssigneeIDs.V))
	for _, id := range previous.AssigneeIDs.V {
		known[id] = true
	}
	var added []string
	for _, id := range card.AssigneeIDs.V {
		if !known[id] {
			added = append(added, id)
		}
	}
	return added
}

func saveCard(ctx context.Context, board Board, cmd command) (Card, error) {
	creating := cmd.Type == "card.create"
	card := Card{Title: cmd.Title, ListID: cmd.ListID}
	if !creating {
		var err error
		card, err = db.SelectOne[Card](ctx, "SELECT * FROM cards WHERE board_id=? AND id=?", board.ID, cmd.ID)
		if err != nil {
			return Card{}, err
		}
		if card.ArchivedAt != nil {
			return Card{}, web.Errorf(409, "Restore this card before editing it.")
		}
		if card.Version != cmd.Version {
			return Card{}, web.Errorf(409, "This card was edited elsewhere. Review the latest version before saving.")
		}
	}
	previous := card
	if raw, ok := cmd.Fields["description"]; creating && ok && raw.Kind() != '"' {
		return Card{}, web.Errorf(400, "Use plain text when creating a card.")
	}
	if err := cmd.Fields.description(ctx, board.OrganizationID, &card); err != nil {
		return Card{}, err
	}
	completed := card.Completed
	if err := cmd.Fields.applyTo(&card, creating); err != nil {
		return Card{}, err
	}
	// A former member may remain on a card, but cannot be added again.
	if added := addedAssignees(previous, card); len(added) > 0 {
		count, err := db.SelectOne[int](ctx, `SELECT count(*) FROM memberships WHERE organization_id=?
            AND id IN (SELECT value FROM json_each(?))`, board.OrganizationID, db.JSON[[]string]{V: added})
		if err != nil {
			return Card{}, err
		}
		if count != len(added) {
			return Card{}, web.Errorf(409, "Choose current members of this organization.")
		}
	}
	if creating {
		key, err := position(ctx, board.ID, card.ListID, "", "")
		if err != nil {
			return Card{}, err
		}
		saved, err := db.SelectOne[Card](ctx, `INSERT INTO cards(id,board_id,list_id,title,description,position,labels,cover,photo_cover,due_date,assignee_id,assignee_ids)
            SELECT ?,board_id,id,?,?,?,?,?,?,?,?,? FROM lists WHERE board_id=? AND id=? RETURNING *`,
			str.ULID(), card.Title, card.Description, key, card.Labels, card.Cover, card.PhotoCover, card.DueDate, card.AssigneeID, card.AssigneeIDs, board.ID, card.ListID)
		if err != nil {
			return Card{}, err
		}
		return cmd.finishCard(ctx, board, previous, saved)
	}
	if card.Completed != completed {
		card.CompletedAt = nil
		if card.Completed {
			now := date.Now(ctx).UnixMilli()
			card.CompletedAt = &now
		}
	}
	saved, err := db.SelectOne[Card](ctx, `UPDATE cards SET title=?,description=?,description_doc=?,labels=?,cover=?,photo_cover=?,due_date=?,assignee_id=?,assignee_ids=?,
        completed=?,checklist=?,completed_at=?,version=version+1 WHERE board_id=? AND id=? AND version=? RETURNING *`,
		card.Title, card.Description, card.DescriptionDoc, card.Labels, card.Cover, card.PhotoCover, card.DueDate, card.AssigneeID, card.AssigneeIDs, card.Completed, card.Checklist,
		card.CompletedAt, board.ID, card.ID, cmd.Version)
	if err != nil {
		return Card{}, err
	}
	return cmd.finishCard(ctx, board, previous, saved)
}
