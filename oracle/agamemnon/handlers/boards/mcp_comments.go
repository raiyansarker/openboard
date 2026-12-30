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
func postAgentComment(ctx context.Context, board Board, name string, input object) (AgentResult, error) {
	var id string
	var revision int64
	invalid := web.Errorf(400, "Supply the card ID, current board revision and all required text fields.")
	if !input.id("id", &id) || !input.read("revision", &revision) {
		return AgentResult{}, invalid
	}
	if revision != board.Revision {
		return AgentResult{}, web.Errorf(409, "The board changed. Check the discussion before posting again.")
	}
	var lines []string
	if name == "post_handoff" {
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
		var text string
		if !input.read("text", &text) || !validTitle(strings.TrimSpace(text), 4000) {
			return AgentResult{}, invalid
		}
		lines = strings.Split(strings.ReplaceAll(strings.TrimSpace(text), "\r\n", "\n"), "\n")
	}
	if len(input) != 0 {
		return AgentResult{}, invalid
	}
	doc := Document{Type: "doc"}
	for _, line := range lines {
		p := Node{Type: "paragraph"}
		if line != "" {
			p.Content = []Node{{Type: "text", Text: line}}
		}
		doc.Content = append(doc.Content, p)
	}
	raw, err := json.Marshal(doc)
	if err != nil {
		return AgentResult{}, err
	}
	cmd := command{Type: "comment.create", CardID: id}
	if err = json.Unmarshal(raw, &cmd.Body); err != nil {
		return AgentResult{}, err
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
	return AgentResult{Action: "coordinating", CardID: id, Value: map[string]any{"commentId": comment, "cardId": id, "revision": saved.Board.Revision}}, nil
}
