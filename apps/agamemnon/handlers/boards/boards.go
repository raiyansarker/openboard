package boards

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"mime"
	"strings"
	"time"
	"unicode/utf16"

	"app/models"
	"app/workspace"
	"github.com/google/uuid"
	"go.laravel.com/db"
	"go.laravel.com/web"
)

type Board struct {
	ID           string  `json:"id"`
	Title        string  `json:"title"`
	Revision     int64   `json:"revision"`
	CreatedAt    int64   `json:"createdAt"`
	UpdatedAt    int64   `json:"updatedAt"`
	Pattern      string  `json:"pattern"`
	Tone         string  `json:"tone"`
	Cover        *string `json:"cover"`
	CoverVersion *int64  `json:"coverVersion"`
	PublicID     *string `json:"publicId"`
	AssigneeID   *string `json:"assigneeId"`
}
type List struct {
	ID       string `json:"id"`
	BoardID  string `json:"boardId"`
	Title    string `json:"title"`
	Color    string `json:"color"`
	Icon     string `json:"icon"`
	Position string `json:"position"`
}
type Snapshot struct {
	Board Board  `json:"board"`
	Lists []List `json:"lists"`
	Cards []Card `json:"cards"`
}

func problem(status int, message string) *web.Response {
	return web.JSON(map[string]string{"error": message}).WithStatus(status)
}

func body(r *web.Request, input any) *web.Response {
	media, _, _ := mime.ParseMediaType(r.Header.Get("Content-Type"))
	if media != "application/json" {
		return problem(415, "Expected JSON.")
	}
	const limit = 128 << 10
	data, err := io.ReadAll(io.LimitReader(r.Body, limit+1))
	if err != nil {
		return problem(400, "Invalid request.")
	}
	if len(data) > limit {
		return problem(413, "Request too large.")
	}
	decoder := json.NewDecoder(strings.NewReader(string(data)))
	decoder.DisallowUnknownFields()
	if decoder.Decode(input) != nil || decoder.Decode(new(any)) != io.EOF {
		return problem(400, "Invalid request.")
	}
	return nil
}
func validTitle(title string, max int) bool {
	return title != "" && !strings.ContainsRune(title, 0) && len(utf16.Encode([]rune(title))) <= max
}

const activeOrganization = "(SELECT organization_id FROM (" + workspace.Current + ") selected)"
const fields = "id,title,revision,created_at,updated_at,pattern,tone"

func Index(r *web.Request) *web.Response {
	boards, err := db.Select[Board](r, "SELECT "+fields+" FROM boards WHERE organization_id="+activeOrganization+" ORDER BY updated_at DESC,id DESC", r.Session().ID(), models.CurrentUser(r).ID)
	if err != nil {
		return web.Fail(err)
	}
	return web.JSON(boards)
}

func Store(r *web.Request) *web.Response {
	input := struct {
		Title    string `json:"title"`
		Template string `json:"template"`
	}{Template: "kanban"}
	if failure := body(r, &input); failure != nil {
		return failure
	}
	input.Title = strings.TrimSpace(input.Title)
	if !validTitle(input.Title, 100) || (input.Template != "kanban" && input.Template != "blank") {
		return problem(400, "Invalid board title or template.")
	}
	snapshot := Snapshot{Lists: []List{}, Cards: []Card{}}
	err := db.Transaction(r, func(ctx context.Context) error {
		now := time.Now().UnixMilli()
		board, err := db.SelectOne[Board](ctx, `INSERT INTO boards (organization_id,title,created_at,updated_at)
 SELECT organization_id,?,?,? FROM (`+workspace.Current+` FOR SHARE OF m) selected RETURNING `+fields, input.Title, now, now, r.Session().ID(), models.CurrentUser(r).ID)
		if err != nil {
			return err
		}
		snapshot.Board = board
		if input.Template == "blank" {
			return nil
		}
		snapshot.Lists, err = db.Select[List](ctx, `WITH initial AS (
 INSERT INTO lists(board_id,title,color,icon,position) VALUES
 (?, 'To do','gray','empty','a0'), (?, 'In progress','orange','half','a1'),
 (?, 'In review','violet','threequarter','a2'), (?, 'Done','green','check','a3')
 RETURNING *) SELECT * FROM initial ORDER BY position`, board.ID, board.ID, board.ID, board.ID)
		return err
	})
	if err != nil {
		return web.Fail(err)
	}
	return web.JSON(snapshot).WithStatus(201)
}

func scoped(ctx context.Context, r *web.Request, lock string) (Board, error) {
	return db.SelectOne[Board](ctx, "SELECT "+fields+" FROM boards WHERE id=? AND organization_id="+activeOrganization+lock, r.PathValue("board"), r.Session().ID(), models.CurrentUser(r).ID)
}

func Show(r *web.Request) *web.Response {
	if !validID(r.PathValue("board")) {
		return problem(404, "Board not found.")
	}
	var snapshot Snapshot
	err := db.Transaction(r, func(ctx context.Context) error {
		board, err := scoped(ctx, r, " FOR SHARE")
		if err != nil {
			return err
		}
		snapshot.Board = board
		snapshot.Lists, err = db.Select[List](ctx, "SELECT * FROM lists WHERE board_id=? ORDER BY position", board.ID)
		if err != nil {
			return err
		}
		snapshot.Cards, err = db.Select[Card](ctx, "SELECT * FROM cards WHERE board_id=? ORDER BY list_id,position", board.ID)
		for i := range snapshot.Cards {
			snapshot.Cards[i].defaults()
		}
		return err
	})
	return result(snapshot, err)
}
func validID(id string) bool { return len(id) == 36 && uuid.Validate(id) == nil }

func result(data any, err error) *web.Response {
	var missing *db.NotFoundError
	if errors.As(err, &missing) {
		return problem(404, "Board or list not found.")
	}
	if err != nil {
		return web.Fail(err)
	}
	return web.JSON(data)
}
