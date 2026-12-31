package boards

import (
	"context"
	"encoding/json/v2"
	"errors"
	"io"
	"mime"
	"strings"
	"time"
	"unicode/utf16"

	"app/models"
	"app/policies"
	"app/services"
	"app/workspace"
	"go.laravel.com/auth"
	"go.laravel.com/db"
	"go.laravel.com/routing"
	"go.laravel.com/str"
	"go.laravel.com/web"
)

type Board struct {
	OrganizationID string      `json:"-"`
	ViewerID       string      `json:"-"`
	MemberID       string      `json:"-"`
	Role           models.Role `json:"-"`
	ID             string      `json:"id"`
	Title          string      `json:"title"`
	Revision       int64       `json:"revision"`
	CreatedAt      int64       `json:"createdAt"`
	UpdatedAt      int64       `json:"updatedAt"`
	Pattern        string      `json:"pattern"`
	Tone           string      `json:"tone"`
	Cover          *string     `json:"cover"`
	CoverVersion   *int64      `json:"coverVersion"`
	PublicKey      *string     `json:"-"`
	Published      bool        `json:"published"`
	AssigneeID     *string     `json:"assigneeId"`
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
	OrganizationID string `json:"organizationId"`
	Access         Access `json:"access"`
	Board          Board  `json:"board"`
	Lists          []List `json:"lists"`
	Cards          []Card `json:"cards"`
}

func problem(status int, message string) *web.Response {
	return web.JSON(map[string]string{"error": message}).WithStatus(status)
}

func body(r *web.Request, input any) *web.Response {
	return limitedBody(r, input, 128<<10)
}

func limitedBody(r *web.Request, input any, limit int) *web.Response {
	media, _, _ := mime.ParseMediaType(r.Header.Get("Content-Type"))
	if media != "application/json" {
		return problem(415, "Expected JSON.")
	}
	data, err := io.ReadAll(io.LimitReader(r.Body, int64(limit)+1))
	if err != nil {
		return problem(400, "Invalid request.")
	}
	if len(data) > limit {
		return problem(413, "Request too large.")
	}
	if json.Unmarshal(data, input, json.RejectUnknownMembers(true)) != nil {
		return problem(400, "Invalid request.")
	}
	return nil
}
func validTitle(title string, max int) bool {
	return title != "" && !strings.ContainsRune(title, 0) && len(utf16.Encode([]rune(title))) <= max
}

// A browser session can switch organizations in another tab. Guard both
// directory reads and board creation with the ID the form was rendered for.
// The organization a caller is acting as travels as a query field, and the
// browser client sends it as a header. Accept either: the choice is checked
// against the session's selection, so a stale one is still refused.
const selectionHeader = "X-OpenBoard-Organization"

func directory(ctx context.Context, r *web.Request) (models.Membership, error) {
	type selection struct {
		OrganizationID *string `json:"organizationId"`
	}
	query, err := r.Query[selection]()
	if err != nil || !optionalQuery(r, "organizationId", query.OrganizationID) {
		return models.Membership{}, web.Errorf(400, "Invalid organization.")
	}
	if query.OrganizationID == nil {
		if header := strings.TrimSpace(r.Header.Get(selectionHeader)); header != "" {
			query.OrganizationID = &header
		}
	}
	if query.OrganizationID != nil && !validID(*query.OrganizationID) {
		return models.Membership{}, web.Errorf(400, "Invalid organization.")
	}
	viewer, err := teammate(ctx, r)
	if err != nil {
		return models.Membership{}, err
	}
	if query.OrganizationID != nil && !strings.EqualFold(*query.OrganizationID, viewer.OrganizationID) {
		return models.Membership{}, web.Errorf(409, "The active organization changed. Review your selection and try again.")
	}
	return viewer, auth.Authorize(ctx, policies.ViewOrganization(viewer))
}

type ListSummary struct {
	ID        string `json:"id"`
	Title     string `json:"title"`
	Color     string `json:"color"`
	Total     int    `json:"total"`
	Completed int    `json:"completed"`
}

type DirectoryEntry struct {
	Board
	Lists db.JSON[[]ListSummary] `json:"lists"`
}

func Index(r *web.Request) *web.Response {
	var boards []DirectoryEntry
	err := db.Transaction(r, func(ctx context.Context) error {
		viewer, err := directory(ctx, r)
		if err != nil {
			return err
		}
		boards, err = db.Select[DirectoryEntry](ctx, `SELECT b.*,
            (SELECT json_group_array(json_object('id',l.id,'title',l.title,'color',l.color,
                'total',l.total,'completed',l.completed) ORDER BY l.position)
                FROM (SELECT l.id,l.title,l.color,l.position,count(c.id) AS total,coalesce(sum(c.completed),0) AS completed
                      FROM lists l LEFT JOIN cards c ON c.board_id=l.board_id AND c.list_id=l.id AND c.archived_at IS NULL
                      WHERE l.board_id=b.id GROUP BY l.id) l) AS lists
            FROM boards b WHERE b.organization_id=? ORDER BY b.updated_at DESC,b.id DESC`, viewer.OrganizationID)
		return err
	})
	return result(boards, err)
}

// Resolve a deep link without revealing any details to nonmembers or
// silently changing the active organization in every open tab.
func Organization(r *web.Request) *web.Response {
	if !validID(r.PathValue("board")) {
		return problem(404, "Board not found.")
	}
	type team struct {
		MemberID string      `json:"-"`
		UserID   string      `json:"-"`
		Role     models.Role `json:"-"`
		ID       string      `json:"id"`
		Name     string      `json:"name"`
	}
	org, err := db.SelectOne[team](r, `SELECT o.id,o.name,m.id AS member_id,m.user_id,m.role FROM boards b
        JOIN organizations o ON o.id=b.organization_id
        JOIN memberships m ON m.organization_id=o.id
        WHERE b.id=? AND m.user_id=?`, r.PathValue("board"), models.CurrentUser(r).ID)
	if err == nil {
		actor := models.Membership{ID: org.MemberID, UserID: org.UserID, Role: org.Role, OrganizationID: org.ID}
		err = auth.Authorize(r, policies.ViewBoard(actor, org.ID))
	}
	return result(org, err)
}

func Store(r *web.Request) *web.Response {
	var input object
	if failure := body(r, &input); failure != nil {
		return failure
	}
	var title string
	template := "kanban"
	if !input.title(&title, 100) || !input.optional("template", &template) || len(input) > 0 || (template != "kanban" && template != "blank") {
		return problem(400, "Invalid board title or template.")
	}
	// Only an explicit picker destination may select another workspace.
	// The standard creation route still rejects stale organization headers.
	membership := directory
	destination := r.PathValue("organization")
	if destination != "" {
		membership = pickerMembership
	}
	snapshot := Snapshot{Lists: []List{}, Cards: []Card{}}
	err := db.Transaction(r, func(ctx context.Context) error {
		viewer, err := membership(ctx, r)
		if err != nil {
			return err
		}
		if err := auth.Authorize(ctx, policies.CreateBoard(viewer)); err != nil {
			return err
		}
		now := time.Now().UnixMilli()
		board, err := db.SelectOne[Board](ctx, `INSERT INTO boards (id,organization_id,title,created_at,updated_at)
            VALUES (?,?,?,?,?) RETURNING *`, str.ULID(), viewer.OrganizationID, title, now, now)
		if err != nil {
			return err
		}
		snapshot.Board = board
		snapshot.OrganizationID = viewer.OrganizationID
		snapshot.Access, err = accessFor(ctx, models.CurrentUser(r), viewer)
		if err != nil {
			return err
		}
		if template == "kanban" {
			_, err = db.Exec(ctx, `INSERT INTO lists(id,board_id,title,color,icon,position) VALUES
            (?,?,'To do','gray','empty','a0'), (?,?,'In progress','orange','half','a1'),
            (?,?,'In review','violet','threequarter','a2'), (?,?,'Done','green','check','a3')`,
				str.ULID(), board.ID, str.ULID(), board.ID, str.ULID(), board.ID, str.ULID(), board.ID)
			if err != nil {
				return err
			}
			snapshot.Lists, err = listsFor(ctx, board.ID)
			if err != nil {
				return err
			}
		}
		if destination != "" {
			return workspace.Activate(ctx, r, viewer.OrganizationID)
		}
		return nil
	})
	if err != nil {
		return result(nil, err)
	}
	if destination != "" {
		services.From(r).Live.Reauthorize()
	}
	return web.JSON(snapshot).WithStatus(201)
}

func listsFor(ctx context.Context, boardID string) ([]List, error) {
	return db.Select[List](ctx, "SELECT * FROM lists WHERE board_id=? ORDER BY position", boardID)
}

// teammate is the membership this browser is acting as. An account with no
// membership is onboarding, not asking after a board that does not exist, so
// it is refused rather than answered as missing: the answer is the same
// whichever board it names, and a 404 would describe a board lookup that never
// happened. Laravel would call this the policy's before check; here it is one
// query that every board route shares.
func teammate(ctx context.Context, r *web.Request) (models.Membership, error) {
	viewer, err := db.SelectOne[models.Membership](ctx,
		`SELECT id,user_id,role,organization_id FROM (`+workspace.Current+`) selected`,
		models.CurrentUser(r).ID, workspace.Active(r))
	if db.IsNotFound(err) {
		return viewer, web.Errorf(403, "Join or create an organization before opening boards.")
	}
	return viewer, err
}

// scoped loads the board this membership can see. A board from another team is
// missing rather than forbidden: the caller must not learn that it exists.
func scoped(ctx context.Context, r *web.Request) (Board, error) {
	viewer, err := teammate(ctx, r)
	if err != nil {
		return Board{}, err
	}
	board, err := db.SelectOne[Board](ctx, `SELECT b.*,? AS member_id,? AS viewer_id,? AS role FROM boards b
        WHERE b.id=? AND b.organization_id=?`,
		viewer.ID, viewer.UserID, viewer.Role, r.PathValue("board"), viewer.OrganizationID)
	if err != nil {
		return Board{}, err
	}
	return board, auth.Authorize(ctx, policies.ViewBoard(board.actor(), board.OrganizationID))
}

func Show(r *web.Request) *web.Response {
	if !validID(r.PathValue("board")) {
		return problem(404, "Board not found.")
	}
	var snapshot Snapshot
	err := db.Transaction(r, func(ctx context.Context) error {
		board, err := scoped(ctx, r)
		if err != nil {
			return err
		}
		snapshot.Board = board
		snapshot.OrganizationID = board.OrganizationID
		snapshot.Access, err = accessFor(ctx, models.CurrentUser(r), board.actor())
		if err != nil {
			return err
		}
		snapshot.Lists, err = listsFor(ctx, board.ID)
		if err != nil {
			return err
		}
		snapshot.Cards, err = db.Select[Card](ctx, "SELECT * FROM cards WHERE board_id=? ORDER BY list_id,position", board.ID)
		return err
	})
	return result(snapshot, err)
}
func validID(id string) bool { return routing.ULID(id) }

// An assignee names a membership. Whether that membership is on this team is a
// question for the database, so only the shape is checked here: a person who
// left the team then answers as a conflict with the roster rather than as a
// malformed request.
func validRef(id string) bool { return id != "" && len(id) <= 64 && id == strings.TrimSpace(id) }

func result(data any, err error) *web.Response {
	var missing *db.NotFoundError
	if errors.As(err, &missing) {
		return problem(404, "The requested item is unavailable.")
	}
	if err != nil {
		return web.Fail(err)
	}
	return web.JSON(data)
}
