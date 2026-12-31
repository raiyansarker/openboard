package boards

import (
	"context"

	"app/policies"
	"go.laravel.com/auth"
	"go.laravel.com/db"
	"go.laravel.com/web"
)

func Sharing(r *web.Request) *web.Response {
	board, err := scoped(r, r)
	if err == nil {
		err = auth.Authorize(r, policies.ManageSharing(board.actor(), board.OrganizationID))
	}
	return result(map[string]any{"publicKey": board.PublicKey}, err)
}

func publication(ctx context.Context, r *web.Request) (Board, error) {
	key := r.PathValue("key")
	board, err := db.SelectOne[Board](ctx, "SELECT * FROM boards WHERE public_key=?", key)
	if err != nil {
		return Board{}, err
	}
	return board, auth.AuthorizeFor(ctx, nil, policies.ViewPublication(key, board.PublicKey))
}

func Public(r *web.Request) *web.Response {
	return sharedRead(r, publication, sharedSnapshot)
}

func PublicComments(r *web.Request) *web.Response {
	return sharedRead(r, publication, sharedComments)
}

type shareLookup func(context.Context, *web.Request) (Board, error)

// Resolve the key and load the permitted projection in one database
// transaction. Public and guest links never inherit workspace privileges.
func sharedRead[T any](r *web.Request, lookup shareLookup, read func(context.Context, *web.Request, Board) (T, error)) *web.Response {
	var output T
	err := db.Transaction(r, func(ctx context.Context) error {
		board, err := lookup(ctx, r)
		if err != nil {
			return err
		}
		output, err = read(ctx, r, board)
		return err
	})
	return result(output, err).WithHeader("X-Robots-Tag", "noindex, nofollow").WithHeader("Referrer-Policy", "no-referrer")
}

// Deliberately separate response types so adding a private workspace
// field cannot silently expose it through a shared link.
type sharedBoard struct {
	CoverVersion *int64  `json:"coverVersion"`
	Title        string  `json:"title"`
	Pattern      string  `json:"pattern"`
	Tone         string  `json:"tone"`
	Cover        *string `json:"cover"`
}
type sharedList struct {
	ID    string `json:"id"`
	Title string `json:"title"`
	Color string `json:"color"`
	Icon  string `json:"icon"`
}
type sharedCard struct {
	PhotoCover     *string              `json:"photoCover"`
	ID             string               `json:"id"`
	ListID         string               `json:"listId"`
	Title          string               `json:"title"`
	Version        int64                `json:"version"`
	Description    string               `json:"description"`
	DescriptionDoc *db.JSON[Document]   `json:"descriptionDoc"`
	CommentCount   int                  `json:"commentCount"`
	Labels         db.JSON[[]Label]     `json:"labels"`
	Cover          *string              `json:"cover"`
	DueDate        *string              `json:"dueDate"`
	Completed      bool                 `json:"completed"`
	Checklist      db.JSON[[]CheckItem] `json:"checklist"`
}

type projection struct {
	Board sharedBoard  `json:"board"`
	Lists []sharedList `json:"lists"`
	Cards []sharedCard `json:"cards"`
}

func sharedSnapshot(ctx context.Context, _ *web.Request, b Board) (projection, error) {
	lists, err := db.Select[sharedList](ctx, "SELECT id,title,color,icon FROM lists WHERE board_id=? ORDER BY position", b.ID)
	if err != nil {
		return projection{}, err
	}
	cards, err := db.Select[sharedCard](ctx, `SELECT id,list_id,title,version,description,description_doc,comment_count,labels,cover,photo_cover,due_date,completed,checklist
        FROM cards WHERE board_id=? AND archived_at IS NULL ORDER BY list_id,position`, b.ID)
	if err != nil {
		return projection{}, err
	}
	for _, card := range cards {
		if card.DescriptionDoc != nil {
			card.DescriptionDoc.V.retainMentions(nil)
		}
	}
	return projection{Board: sharedBoard{Title: b.Title, Pattern: b.Pattern, Tone: b.Tone, Cover: b.Cover, CoverVersion: b.CoverVersion}, Lists: lists, Cards: cards}, nil
}

type sharedComment struct {
	ID        string            `json:"id"`
	ParentID  *string           `json:"parentId"`
	Author    string            `json:"author"`
	Body      db.JSON[Document] `json:"body"`
	Revision  int64             `json:"revision"`
	CreatedAt int64             `json:"createdAt"`
}
type sharedPage struct {
	Items []sharedComment `json:"items"`
	More  bool            `json:"more"`
}

func sharedComments(ctx context.Context, r *web.Request, board Board) (sharedPage, error) {
	before, err := discussionCursor(r)
	if err != nil {
		return sharedPage{}, err
	}
	cardID := r.PathValue("card")
	if _, err := db.SelectOne[string](ctx, "SELECT id FROM cards WHERE archived_at IS NULL AND board_id=? AND id=?", board.ID, cardID); err != nil {
		return sharedPage{}, err
	}
	page, err := readComments(ctx, board, cardID, before)
	if err != nil {
		return sharedPage{}, err
	}
	items := make([]sharedComment, len(page.Items))
	for i, c := range page.Items {
		c.Body.V.retainMentions(nil)
		author := c.Author
		if c.Agent != nil {
			author += " (via AI)"
		}
		items[i] = sharedComment{ID: c.ID, ParentID: c.ParentID, Author: author, Body: c.Body, Revision: c.Revision, CreatedAt: c.CreatedAt}
	}
	return sharedPage{Items: items, More: page.More}, nil
}
