package boards

import (
	"context"
	"strings"
	"unicode/utf16"

	"app/models"
	"app/notices"
	"app/policies"

	"go.laravel.com/auth"
	"go.laravel.com/date"
	"go.laravel.com/db"
	"go.laravel.com/str"
	"go.laravel.com/web"
)

var reactions = []string{"👍", "❤️", "🎉", "👀"}

type Reaction struct {
	Emoji    string `json:"emoji"`
	Author   string `json:"author"`
	MemberID string `json:"memberId"`
}

type Comment struct {
	BlockerID *string              `json:"blockerId,omitempty"`
	Agent     *string              `json:"agent,omitempty"`
	ID        string               `json:"id"`
	CardID    string               `json:"cardId"`
	Author    string               `json:"author"`
	MemberID  *string              `json:"memberId"`
	Body      db.JSON[Document]    `json:"body"`
	CreatedAt int64                `json:"createdAt"`
	Revision  int64                `json:"revision"`
	ParentID  *string              `json:"parentId"`
	Reactions db.JSON[[]Reaction]  `json:"reactions"`
	Can       policies.Permissions `json:"can"`
}

type CommentPage struct {
	Items []Comment `json:"items"`
	More  bool      `json:"more"`
}

func discussionCursor(r *web.Request) (*int64, error) {
	type query struct {
		Before *int64 `json:"before"`
	}
	params, err := r.Query[query]()
	if err != nil || !optionalQuery(r, "before", params.Before) || params.Before != nil && *params.Before < 1 {
		return nil, web.Errorf(400, "Invalid discussion cursor.")
	}
	return params.Before, nil
}

func Comments(r *web.Request) *web.Response {
	before, err := discussionCursor(r)
	if err != nil {
		return web.Fail(err)
	}
	var page CommentPage
	err = db.Transaction(r, func(ctx context.Context) error {
		board, err := scoped(ctx, r)
		if err != nil {
			return err
		}
		cardID := r.PathValue("card")
		archived, err := db.SelectOne[bool](ctx, "SELECT archived_at IS NOT NULL FROM cards WHERE board_id=? AND id=?", board.ID, cardID)
		if err != nil {
			return err
		}
		page, err = readComments(ctx, board, cardID, before)
		if err != nil {
			return err
		}
		for i := range page.Items {
			c := &page.Items[i]
			if archived {
				c.Can = policies.Permissions{"reply": false, "react": false, "delete": false}
				continue
			}
			author := ""
			if c.MemberID != nil {
				author = *c.MemberID
			}
			c.Can, err = policies.Evaluate(ctx, models.CurrentUser(r), map[string]auth.Ability[models.User]{
				"delete": policies.DeleteComment(board.actor(), board.OrganizationID, author),
				"react":  policies.ChangeBoard(board.actor(), board.OrganizationID, "comment.react"),
				"reply":  policies.ChangeBoard(board.actor(), board.OrganizationID, "comment.create"),
			})
			if err != nil {
				return err
			}
		}
		return nil
	})
	return result(page, err)
}

// Callers verify that the card belongs to the board and is visible to the reader.
func readComments(ctx context.Context, board Board, cardID string, before *int64) (CommentPage, error) {
	const size = 30
	cursor := board.Revision + 1
	if before != nil {
		cursor = *before
	}
	comments, err := db.Select[Comment](ctx, `SELECT c.*,a.client AS agent,
        (SELECT json_group_array(json_object('memberId',r.member_id,'author',r.author,'emoji',r.emoji) ORDER BY r.id)
        FROM comment_reactions r WHERE r.comment_id=c.id) AS reactions
        FROM comments c LEFT JOIN mcp_changes a ON a.board_id=? AND a.revision=c.revision
          AND a.card_id=c.card_id AND a.tool IN ('post_comment','post_handoff','report_blocker')
        WHERE c.card_id=? AND c.revision<? ORDER BY c.revision DESC LIMIT ?`, board.ID, cardID, cursor, size+1)
	if err != nil {
		return CommentPage{}, err
	}
	return CommentPage{Items: comments[:min(size, len(comments))], More: len(comments) > size}, nil
}

func displayName(user *models.User) string {
	name := strings.TrimSpace(user.Name)
	if name == "" || strings.EqualFold(name, user.Email) {
		return "Member"
	}
	length := 0
	for i, r := range name {
		length += utf16.RuneLen(r)
		if length > 80 {
			return name[:i]
		}
	}
	return name
}

func discuss(ctx context.Context, board Board, cmd command) (Card, error) {
	if _, err := db.SelectOne[string](ctx, "SELECT id FROM cards WHERE archived_at IS NULL AND id=? AND board_id=?", cmd.CardID, board.ID); err != nil {
		return Card{}, err
	}
	var delta int
	switch cmd.Type {
	case "comment.create":
		if err := postComment(ctx, board, cmd); err != nil {
			return Card{}, err
		}
		delta = 1
	case "comment.delete":
		_, err := db.SelectOne[string](ctx, "DELETE FROM comments WHERE card_id=? AND id=? AND member_id=? RETURNING id", cmd.CardID, cmd.ID, board.MemberID)
		if err != nil {
			return Card{}, err
		}
		delta = -1
	case "comment.react":
		if err := react(ctx, board, cmd); err != nil {
			return Card{}, err
		}
	}
	// Discussion updates must never invalidate a simultaneous card edit.
	return db.SelectOne[Card](ctx, `UPDATE cards SET comment_count=comment_count+?,comments_revision=?
        WHERE board_id=? AND id=? RETURNING *`, delta, board.Revision+1, board.ID, cmd.CardID)
}

func postComment(ctx context.Context, board Board, cmd command) error {
	doc, text, err := readDocument(ctx, board.OrganizationID, cmd.Body)
	if err != nil {
		return err
	}
	if strings.TrimSpace(text) == "" && len(doc.photoIDs()) == 0 {
		return web.Errorf(400, "Write a comment first.")
	}
	var parent *string
	if cmd.ParentID != "" {
		// Replies to replies belong to the same root thread.
		root, err := db.SelectOne[string](ctx, "SELECT coalesce(parent_id,id) FROM comments WHERE card_id=? AND id=?", cmd.CardID, cmd.ParentID)
		if err != nil {
			return err
		}
		parent = &root
	}
	id := str.ULID()
	author := displayName(models.CurrentUser(ctx))
	_, err = db.Exec(ctx, `INSERT INTO comments(id,card_id,member_id,author,parent_id,body,revision,created_at)
        VALUES (?,?,?,?,?,?,?,?)`, id, cmd.CardID, board.MemberID, author, parent,
		db.JSON[Document]{V: doc}, board.Revision+1, date.Now(ctx).UnixMilli())
	if err != nil {
		return err
	}
	// A comment owns its photos. They are inserted against this comment so
	// removing it drops the images with the surrounding discussion.
	if err := cmd.storePhotos(ctx, cmd.CardID, &id, doc.photoIDs()); err != nil {
		return err
	}
	kind := notices.Comment
	if parent != nil {
		kind = notices.Reply
	}
	return cmd.inboxes.record(ctx, activity{board: board.ID, actor: board.MemberID, name: author, kind: kind, card: &cmd.CardID, comment: &id, recipients: doc.mentions()})
}

func react(ctx context.Context, board Board, cmd command) error {
	if _, err := db.SelectOne[string](ctx, "SELECT id FROM comments WHERE card_id=? AND id=?", cmd.CardID, cmd.ID); err != nil {
		return err
	}
	if !cmd.On {
		_, err := db.Exec(ctx, "DELETE FROM comment_reactions WHERE comment_id=? AND member_id=? AND emoji=?", cmd.ID, board.MemberID, cmd.Emoji)
		return err
	}
	_, err := db.Exec(ctx, `INSERT INTO comment_reactions(id,comment_id,member_id,author,emoji)
        VALUES (?,?,?,?,?) ON CONFLICT(comment_id,member_id) DO UPDATE SET emoji=excluded.emoji,author=excluded.author`,
		str.ULID(), cmd.ID, board.MemberID, displayName(models.CurrentUser(ctx)), cmd.Emoji)
	return err
}
