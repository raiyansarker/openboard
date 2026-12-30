package boards

import (
	"app/services"
	"context"
	"encoding/json"
	"strings"
	"time"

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
	ID       string     `json:"id"`
	BeforeID moveTarget `json:"beforeId"`

	Type   string `json:"type"`
	Title  string `json:"title"`
	ListID string `json:"listId"`
	Color  string `json:"color"`
	Icon   string `json:"icon"`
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
	var cmd command
	if failure := body(r, &cmd); failure != nil {
		return failure
	}
	cmd.ID = strings.ToLower(cmd.ID)
	cmd.Title = strings.TrimSpace(cmd.Title)
	cmd.ListID = strings.ToLower(cmd.ListID)
	if !cmd.valid() {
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
	var change map[string]any
	switch cmd.Type {
	case "board.rename":
		board.Title = cmd.Title
		change = map[string]any{"kind": "board.update"}
	case "list.move", "card.move":
		key, err := position(ctx, board.ID, cmd.ListID, cmd.ID, cmd.BeforeID.id)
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
		if cmd.Icon == "" {
			cmd.Icon = "none"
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
	board.UpdatedAt = time.Now().UnixMilli()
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
