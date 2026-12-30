package boards

import (
	"context"
	"encoding/json"

	"app/services"

	"go.laravel.com/date"
	"go.laravel.com/db"
	"go.laravel.com/str"
	"go.laravel.com/web"
)

const historySize = 100

type Card struct {
	ID               string            `json:"id"`
	BoardID          string            `json:"boardId"`
	ListID           string            `json:"listId"`
	Position         string            `json:"position"`
	Version          int64             `json:"version"`
	Title            string            `json:"title"`
	Description      string            `json:"description"`
	DescriptionDoc   *json.RawMessage  `json:"descriptionDoc"`
	CommentCount     int               `json:"commentCount"`
	CommentsRevision int64             `json:"commentsRevision"`
	Labels           []json.RawMessage `json:"labels" db:"-"`
	Cover            *string           `json:"cover"`
	PhotoCover       *string           `json:"photoCover"`
	DueDate          *string           `json:"dueDate"`
	AssigneeID       *string           `json:"assigneeId"`
	Completed        bool              `json:"completed"`
	Checklist        []json.RawMessage `json:"checklist" db:"-"`
}

func (c *Card) defaults() {
	c.Labels = []json.RawMessage{}
	c.Checklist = []json.RawMessage{}
}

type command struct {
	Type, ID, ListID, BeforeID string
	Title, Color, Icon         string
}

type event struct {
	Type   string         `json:"type"`
	Board  Board          `json:"board"`
	Change map[string]any `json:"change"`
}

func Update(r *web.Request) *web.Response {
	if !validID(r.PathValue("board")) {
		return problem(404, "Board not found.")
	}
	var input object
	if failure := body(r, &input); failure != nil {
		return failure
	}
	var cmd command
	if !cmd.parse(input) {
		return problem(400, "Unsupported or invalid board command.")
	}
	var updated event
	err := db.Transaction(r, func(ctx context.Context) error {
		board, err := scoped(ctx, r)
		if err != nil {
			return err
		}
		updated, err = apply(ctx, board, cmd)
		return err
	})
	if err == nil {
		services.From(r).Live.Notify(updated.Board.ID)
	}
	return result(updated, err)
}

func apply(ctx context.Context, board Board, cmd command) (event, error) {
	if (cmd.Type == "board.delete" || cmd.Type == "list.delete") && !board.Role.Manager() {
		return event{}, web.Errorf(403, "Only owners and admins can delete lists or boards.")
	}
	var change map[string]any
	switch cmd.Type {
	case "board.delete":
		// The board owns its history and socket leases. Deleting it removes
		// those rows too, so this final receipt only goes to the caller.
		_, err := db.Exec(ctx, "DELETE FROM boards WHERE id=?", board.ID)
		board.Revision++
		return event{"change", board, map[string]any{"kind": "board.delete"}}, err
	case "list.delete", "card.delete":
		sql := "DELETE FROM cards WHERE board_id=? AND id=? RETURNING id"
		if cmd.Type == "list.delete" {
			sql = "DELETE FROM lists WHERE board_id=? AND id=? RETURNING id"
		}
		id, err := db.SelectOne[string](ctx, sql, board.ID, cmd.ID)
		if err != nil {
			return event{}, err
		}
		change = map[string]any{"kind": cmd.Type, "id": id}
	case "board.rename":
		board.Title = cmd.Title
		change = map[string]any{"kind": "board.update"}
	case "list.update":
		list, err := db.SelectOne[List](ctx, `UPDATE lists SET
            title=coalesce(nullif(?,''),title),
            color=coalesce(nullif(?,''),color),
            icon=coalesce(nullif(?,''),icon)
            WHERE board_id=? AND id=? RETURNING *`, cmd.Title, cmd.Color, cmd.Icon, board.ID, cmd.ID)
		if err != nil {
			return event{}, err
		}
		change = map[string]any{"kind": "list.put", "list": list}
	case "list.move", "card.move":
		key, err := position(ctx, board.ID, cmd.ListID, cmd.ID, cmd.BeforeID)
		if err != nil {
			return event{}, err
		}
		if cmd.Type == "list.move" {
			list, err := db.SelectOne[List](ctx, `UPDATE lists SET position=? WHERE board_id=? AND id=? RETURNING *`, key, board.ID, cmd.ID)
			if err != nil {
				return event{}, err
			}
			change = map[string]any{"kind": "list.put", "list": list}
		} else {
			card, err := db.SelectOne[Card](ctx, `UPDATE cards SET list_id=?,position=?
 WHERE board_id=? AND id=? AND EXISTS (SELECT 1 FROM lists WHERE board_id=? AND id=?) RETURNING *`, cmd.ListID, key, board.ID, cmd.ID, board.ID, cmd.ListID)
			if err != nil {
				return event{}, err
			}
			card.defaults()
			change = map[string]any{"kind": "card.put", "card": card}
		}
	case "list.create":
		key, err := position(ctx, board.ID, "", "", "")
		if err != nil {
			return event{}, err
		}
		list, err := db.SelectOne[List](ctx, `INSERT INTO lists(id,board_id,title,color,icon,position)
 VALUES (?,?,?,?,?,?) RETURNING *`, str.ULID(), board.ID, cmd.Title, cmd.Color, cmd.Icon, key)
		if err != nil {
			return event{}, err
		}
		change = map[string]any{"kind": "list.put", "list": list}
	case "card.create":
		key, err := position(ctx, board.ID, cmd.ListID, "", "")
		if err != nil {
			return event{}, err
		}
		card, err := db.SelectOne[Card](ctx, `INSERT INTO cards(id,board_id,list_id,title,position)
 SELECT ?,board_id,id,?,? FROM lists WHERE board_id=? AND id=? RETURNING *`, str.ULID(), cmd.Title, key, board.ID, cmd.ListID)
		if err != nil {
			return event{}, err
		}
		card.defaults()
		change = map[string]any{"kind": "card.put", "card": card}
	}
	board.Revision++
	board.UpdatedAt = date.Now(ctx).UnixMilli()
	updated := event{"change", board, change}
	data, err := json.Marshal(updated)
	if err != nil {
		return event{}, err
	}
	if _, err = db.Exec(ctx, "UPDATE boards SET title=?,revision=?,updated_at=? WHERE id=?", board.Title, board.Revision, board.UpdatedAt, board.ID); err != nil {
		return event{}, err
	}
	_, err = db.Exec(ctx, "INSERT INTO board_events(id,board_id,revision,payload) VALUES (?,?,?,?)", str.ULID(), board.ID, board.Revision, string(data))
	if err == nil && board.Revision > historySize {
		_, err = db.Exec(ctx, "DELETE FROM board_events WHERE board_id=? AND revision<=?", board.ID, board.Revision-historySize)
	}
	return updated, err
}
