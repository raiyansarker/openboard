package boards

import (
	"context"
	"encoding/json/v2"
	"strings"

	"app/models"
	"go.laravel.com/auth"
	"go.laravel.com/db"
	"go.laravel.com/web"
)

// A tool can submit text only. Constructing the nodes here prevents the input
// from becoming a mention, an attachment or a client-supplied author.
func postAgentComment(ctx context.Context, board Board, name string, input object, preview bool) (AgentResult, error) {
	var id string
	var revision int64
	invalid := web.Errorf(400, "Supply the card ID, current board revision and all required text fields.")
	if !input.id("id", &id) || !input.read("revision", &revision) {
		return AgentResult{}, invalid
	}
	if revision != board.Revision {
		return AgentResult{}, web.Errorf(409, "The board changed to revision %d. Check the discussion before posting again.", board.Revision)
	}
	var lines []string
	var blocker, body, format string
	if name == "report_blocker" {
		var reason, resolver string
		if !input.id("blockerId", &blocker) || !input.read("reason", &reason) || !input.read("resolver", &resolver) || !validTitle(strings.TrimSpace(reason), 240) || !validTitle(strings.TrimSpace(resolver), 240) || strings.ContainsAny(reason+resolver, "\r\n") {
			return AgentResult{}, invalid
		}
		title, err := checkBlocker(ctx, board.ID, id, blocker)
		if err != nil {
			return AgentResult{}, err
		}
		lines = []string{"Blocked by — " + title, "Reason — " + strings.TrimSpace(reason), "Can resolve — " + strings.TrimSpace(resolver)}
	} else if name == "post_handoff" {
		for _, field := range []struct{ key, label string }{
			{"completed", "Completed"}, {"verification", "Verification"}, {"risks", "Risks"}, {"nextOwner", "Next owner"}, {"nextStep", "Next step"},
		} {
			var text string
			if !input.read(field.key, &text) || !validTitle(strings.TrimSpace(text), 240) || strings.ContainsAny(text, "\r\n") {
				return AgentResult{}, invalid
			}
			lines = append(lines, field.label+" — "+strings.TrimSpace(text))
		}
	} else {
		if !input.read("text", &body) || !validTitle(strings.TrimSpace(body), 4000) {
			return AgentResult{}, invalid
		}
		// Omitted means plain, so grants that already post literal text keep
		// their rendering.
		if !input.optional("format", &format) || (format != "" && format != plainFormat && format != markdownFormat) {
			return AgentResult{}, invalid
		}
		body = strings.ReplaceAll(strings.TrimSpace(body), "\r\n", "\n")
		lines = strings.Split(body, "\n")
	}
	if len(input) != 0 {
		return AgentResult{}, invalid
	}
	doc := plainDocument(lines)
	if format == markdownFormat {
		doc = markdownDocument(body)
	}
	raw, err := json.Marshal(doc)
	if err != nil {
		return AgentResult{}, err
	}
	cmd := command{Type: "comment.create", CardID: id}
	if err = json.Unmarshal(raw, &cmd.Body); err != nil {
		return AgentResult{}, err
	}
	if preview {
		_, err := db.SelectOne[string](ctx, "SELECT id FROM cards WHERE archived_at IS NULL AND board_id=? AND id=?", board.ID, id)
		return AgentResult{CardID: id}, err
	}
	author, err := db.SelectOne[models.User](ctx, "SELECT id,name,email FROM users WHERE id=?", board.ViewerID)
	if err != nil {
		return AgentResult{}, err
	}
	saved, err := apply(auth.WithUser(ctx, &author), board, cmd, nil)
	if err != nil {
		return AgentResult{}, err
	}
	comment, err := db.SelectOne[string](ctx, "SELECT id FROM comments WHERE card_id=? AND revision=?", id, saved.Board.Revision)
	if err != nil {
		return AgentResult{}, err
	}
	if blocker != "" {
		if _, err = db.Exec(ctx, "UPDATE comments SET blocker_id=? WHERE id=?", blocker, comment); err != nil {
			return AgentResult{}, err
		}
	}
	return AgentResult{Action: "coordinating", CardID: id, Value: map[string]any{"commentId": comment, "cardId": id, "revision": saved.Board.Revision}}, nil
}

// Both endpoints and the entire path are checked in the write transaction.
// Follow inactive edges too. Reopening or restoring a card must never create a cycle.
func checkBlocker(ctx context.Context, boardID, cardID, blockerID string) (string, error) {
	title, err := db.SelectOne[string](ctx, `SELECT p.title FROM cards c JOIN cards p ON p.board_id=c.board_id
    WHERE c.board_id=? AND c.id=? AND p.id=? AND c.completed=0 AND p.completed=0
    AND c.archived_at IS NULL AND p.archived_at IS NULL`, boardID, cardID, blockerID)
	if err != nil {
		return "", err
	}
	conflict, err := db.SelectOne[bool](ctx, `WITH RECURSIVE chain(id) AS (
    SELECT ? UNION
    SELECT r.blocker_id FROM comments r JOIN chain ON chain.id=r.card_id WHERE r.blocker_id IS NOT NULL
 ) SELECT EXISTS(SELECT 1 FROM chain WHERE id=?) OR EXISTS(
    SELECT 1 FROM comments WHERE card_id=? AND blocker_id=?)`, blockerID, cardID, cardID, blockerID)
	if err != nil {
		return "", err
	}
	if conflict {
		return "", web.Errorf(409, "This blocker already exists or would create a circular dependency.")
	}
	return title, nil
}
