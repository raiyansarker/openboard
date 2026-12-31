package boards

import (
	"context"
	"strings"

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
	AssigneeID       *string              `json:"assigneeId"`
	Completed        bool                 `json:"completed"`
	Checklist        db.JSON[[]CheckItem] `json:"checklist"`
}

// sameRef reports whether a value is kept as it was. A card whose assignee has
// left keeps that id, and saving the card again must not read as a fresh
// assignment, or the board would refuse every edit an owner makes to it.
func sameRef(a, b *string) bool {
	if a == nil || b == nil {
		return a == nil && b == nil
	}
	return *a == *b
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

func saveCard(ctx context.Context, board Board, cmd command) (Card, error) {
	creating := cmd.Type == "card.create"
	card := Card{Title: cmd.Title, ListID: cmd.ListID}
	if !creating {
		var err error
		card, err = db.SelectOne[Card](ctx, "SELECT * FROM cards WHERE board_id=? AND id=?", board.ID, cmd.ID)
		if err != nil {
			return Card{}, err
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
	// Only a new assignment is checked against the roster. A patch that sends
	// back the id already stored keeps whatever the card held, so the departure
	// of that person does not block the rest of the edit.
	if creating || !sameRef(card.AssigneeID, previous.AssigneeID) {
		if err := checkAssignee(ctx, board.OrganizationID, card.AssigneeID); err != nil {
			return Card{}, err
		}
	}
	if creating {
		key, err := position(ctx, board.ID, card.ListID, "", "")
		if err != nil {
			return Card{}, err
		}
		saved, err := db.SelectOne[Card](ctx, `INSERT INTO cards(id,board_id,list_id,title,description,position,labels,cover,photo_cover,due_date,assignee_id)
            SELECT ?,board_id,id,?,?,?,?,?,?,?,? FROM lists WHERE board_id=? AND id=? RETURNING *`,
			str.ULID(), card.Title, card.Description, key, card.Labels, card.Cover, card.PhotoCover, card.DueDate, card.AssigneeID, board.ID, card.ListID)
		if err != nil {
			return Card{}, err
		}
		return cmd.finishCard(ctx, board, previous, saved)
	}
	if card.Completed != completed {
		// Complete at the bottom, reopen at the top. Ordinary edits keep
		// the latest position, including moves made by a different user.
		before := ""
		var err error
		if !card.Completed {
			before, err = db.SelectOne[string](ctx, `SELECT coalesce((SELECT id FROM cards
                WHERE board_id=? AND list_id=? AND id<>? ORDER BY position LIMIT 1),'')`, board.ID, card.ListID, card.ID)
			if err != nil {
				return Card{}, err
			}
		}
		card.Position, err = position(ctx, board.ID, card.ListID, card.ID, before)
		if err != nil {
			return Card{}, err
		}
	}
	saved, err := db.SelectOne[Card](ctx, `UPDATE cards SET title=?,description=?,description_doc=?,labels=?,cover=?,photo_cover=?,due_date=?,assignee_id=?,
        completed=?,checklist=?,position=?,version=version+1 WHERE board_id=? AND id=? AND version=? RETURNING *`,
		card.Title, card.Description, card.DescriptionDoc, card.Labels, card.Cover, card.PhotoCover, card.DueDate, card.AssigneeID, card.Completed, card.Checklist,
		card.Position, board.ID, card.ID, cmd.Version)
	if err != nil {
		return Card{}, err
	}
	return cmd.finishCard(ctx, board, previous, saved)
}
