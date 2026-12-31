package boards

import (
	"cmp"
	"context"
	"crypto/rand"
	"encoding/json"
	"maps"
	"slices"

	"app/models"
	"app/policies"
	"app/services"

	"go.laravel.com/auth"
	"go.laravel.com/date"
	"go.laravel.com/db"
	"go.laravel.com/str"
	"go.laravel.com/web"
)

const historySize = 100

type command struct {
	photos                     []photo
	inboxes                    inboxes
	Enabled                    bool
	CardID, ParentID, Emoji    string
	On                         bool
	Body                       object
	Pattern, Tone              string
	AssigneeID, Cover          *string
	HasCover                   bool
	Type, ID, ListID, BeforeID string
	Title, Color, Icon         string
	Version, Revision          int64
	Fields                     object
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
	if failure := cmd.load(r); failure != nil {
		return failure
	}
	cmd.inboxes = inboxes{}
	var updated event
	err := db.Transaction(r, func(ctx context.Context) error {
		board, err := scoped(ctx, r)
		if err != nil {
			return err
		}
		updated, err = apply(ctx, board, cmd, nil)
		return err
	})
	if err == nil {
		services.From(r).Live.Notify(updated.Board.ID)
	}
	return result(updated, err)
}

func apply(ctx context.Context, board Board, cmd command, guest *models.BoardGuest) (event, error) {
	ability := policies.ChangeBoard(board.actor(), board.OrganizationID, cmd.Type)
	if guest != nil {
		ability = policies.EditGuestBoard(*guest, board.ID, cmd.Type, slices.Collect(maps.Keys(cmd.Fields)))
	} else if cmd.Type == "comment.delete" {
		author, err := db.SelectOne[string](ctx, `SELECT coalesce(c.member_id,'') FROM comments c JOIN cards k ON k.id=c.card_id
            WHERE k.board_id=? AND c.card_id=? AND c.id=?`, board.ID, cmd.CardID, cmd.ID)
		if err != nil {
			return event{}, err
		}
		ability = policies.DeleteComment(board.actor(), board.OrganizationID, author)
	}
	if err := auth.Authorize(ctx, ability); err != nil {
		return event{}, err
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
	case "board.cover", "board.cover.remove":
		if err := cmd.changeCover(ctx, &board); err != nil {
			return event{}, err
		}
		change = map[string]any{"kind": "board.update"}
	case "board.publish":
		// Preserve the key on retries. Unpublishing invalidates it for
		// good, and a future publication starts with a fresh random key.
		if cmd.Enabled && !board.Published {
			key := rand.Text()
			board.PublicKey = &key
		}
		if !cmd.Enabled {
			board.PublicKey = nil
		}
		board.Published = cmd.Enabled
		if _, err := db.Exec(ctx, "UPDATE boards SET public_key=? WHERE id=?", board.PublicKey, board.ID); err != nil {
			return event{}, err
		}
		change = map[string]any{"kind": "board.update"}
	case "board.assign":
		// Naming a lead is explicit, so it always resolves against the roster.
		if err := checkAssignee(ctx, board.OrganizationID, cmd.AssigneeID); err != nil {
			return event{}, err
		}
		if err := cmd.inboxes.assigned(ctx, board, nil, board.AssigneeID, cmd.AssigneeID); err != nil {
			return event{}, err
		}
		board.AssigneeID = cmd.AssigneeID
		change = map[string]any{"kind": "board.update"}
	case "board.design":
		board.Pattern = cmp.Or(cmd.Pattern, board.Pattern)
		board.Tone = cmp.Or(cmd.Tone, board.Tone)
		if cmd.HasCover {
			board.Cover = cmd.Cover
		}
		change = map[string]any{"kind": "board.update"}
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
 WHERE board_id=? AND id=? AND archived_at IS NULL AND EXISTS (SELECT 1 FROM lists WHERE board_id=? AND id=?) RETURNING *`, cmd.ListID, key, board.ID, cmd.ID, board.ID, cmd.ListID)
			if err != nil {
				return event{}, err
			}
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
	case "comment.create", "comment.delete", "comment.react":
		card, err := discuss(ctx, board, cmd)
		if err != nil {
			return event{}, err
		}
		change = map[string]any{"kind": "card.put", "card": card}
	case "list.archive-completed":
		at := date.Now(ctx).UnixMilli()
		ids, err := db.Select[string](ctx, `UPDATE cards SET archived_at=?,version=version+1
   WHERE board_id=? AND list_id=? AND completed=1 AND archived_at IS NULL RETURNING id`, at, board.ID, cmd.ID)
		if err != nil {
			return event{}, err
		}
		if len(ids) == 0 {
			return event{}, web.Errorf(409, "There are no completed cards to archive in this list.")
		}
		change = map[string]any{"kind": "cards.archived", "ids": ids, "at": at}
	case "cards.undo-archive":
		// Use the server's batch, even if the board was filtered or another
		// member changed a different card before Undo was pressed.
		ids, err := db.Select[string](ctx, `UPDATE cards SET archived_at=NULL,version=version+1
        WHERE board_id=? AND (id,archived_at) IN (
          SELECT item.value,json_extract(e.payload,'$.change.at')
          FROM board_events e,json_each(e.payload,'$.change.ids') item
          WHERE e.board_id=? AND e.revision=? AND json_extract(e.payload,'$.change.kind')='cards.archived'
        ) RETURNING id`, board.ID, board.ID, cmd.Revision)
		if err != nil {
			return event{}, err
		}
		if len(ids) == 0 {
			return event{}, web.Errorf(409, "This archive can no longer be undone. Review the archived cards.")
		}
		change = map[string]any{"kind": "cards.restored", "ids": ids}
	case "cards.restore-all":
		// Only restore the set the member confirmed, even if another tab archives more cards.
		if board.Revision != cmd.Revision {
			return event{}, web.Errorf(409, "The board changed. Review the archive and try again.")
		}
		ids, err := db.Select[string](ctx, `UPDATE cards SET archived_at=NULL,version=version+1
    WHERE board_id=? AND archived_at IS NOT NULL RETURNING id`, board.ID)
		if err != nil {
			return event{}, err
		}
		if len(ids) == 0 {
			return event{}, web.Errorf(409, "There are no archived cards to restore.")
		}
		change = map[string]any{"kind": "cards.restored", "ids": ids}
	case "card.archive":
		at := date.Now(ctx).UnixMilli()
		card, err := db.SelectOne[Card](ctx, `UPDATE cards SET archived_at=?,version=version+1
   WHERE board_id=? AND id=? AND version=? AND archived_at IS NULL RETURNING *`, at, board.ID, cmd.ID, cmd.Version)
		if err != nil {
			return event{}, err
		}
		change = map[string]any{"kind": "card.put", "card": card}
	case "card.restore":
		card, err := db.SelectOne[Card](ctx, `UPDATE cards SET archived_at=NULL,version=version+1
   WHERE board_id=? AND id=? AND version=? AND archived_at IS NOT NULL RETURNING *`, board.ID, cmd.ID, cmd.Version)
		if err != nil {
			return event{}, err
		}
		change = map[string]any{"kind": "card.put", "card": card}
	case "card.create", "card.update":
		card, err := saveCard(ctx, board, cmd)
		if err != nil {
			return event{}, err
		}
		change = map[string]any{"kind": "card.put", "card": card}
	default:
		return event{}, web.Errorf(400, "Unsupported board command.")
	}
	board.Revision++
	board.UpdatedAt = date.Now(ctx).UnixMilli()
	updated := event{"change", board, change}
	data, err := json.Marshal(updated)
	if err != nil {
		return event{}, err
	}
	if _, err = db.Exec(ctx, `UPDATE boards SET title=?,revision=?,updated_at=?,pattern=?,tone=?,cover=?,cover_version=?,assignee_id=? WHERE id=?`,
		board.Title, board.Revision, board.UpdatedAt, board.Pattern, board.Tone, board.Cover, board.CoverVersion, board.AssigneeID, board.ID); err != nil {
		return event{}, err
	}
	_, err = db.Exec(ctx, "INSERT INTO board_events(id,board_id,revision,payload) VALUES (?,?,?,?)", str.ULID(), board.ID, board.Revision, string(data))
	if err == nil && board.Revision > historySize {
		_, err = db.Exec(ctx, "DELETE FROM board_events WHERE board_id=? AND revision<=?", board.ID, board.Revision-historySize)
	}
	return updated, err
}
