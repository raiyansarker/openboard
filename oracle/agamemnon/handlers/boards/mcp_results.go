package boards

import (
	"context"

	"app/services"
	"go.laravel.com/db"
)

func agentBoardURL(ctx context.Context, id string) string {
	s := services.From(ctx)
	base := s.Frontend
	if base == "" {
		base = s.MCPOrigin
	}
	return base + "/b/" + id
}

// Deliberately project the same fields for reads and mutation receipts. Rich
// document attributes, photo references and discussion metadata stay private.
func agentCard(ctx context.Context, card Card) (map[string]any, error) {
	blockers, err := db.Select[string](ctx, `SELECT p.id FROM cards c JOIN comments r ON r.card_id=c.id
  JOIN cards p ON p.id=r.blocker_id AND p.board_id=c.board_id
  WHERE c.board_id=? AND c.id=? AND p.completed=0 AND p.archived_at IS NULL ORDER BY p.id`, card.BoardID, card.ID)
	if err != nil {
		return nil, err
	}
	if blockers == nil {
		blockers = []string{}
	}
	return map[string]any{
		"id": card.ID, "boardId": card.BoardID, "listId": card.ListID, "version": card.Version, "position": card.Position,
		"url": agentBoardURL(ctx, card.BoardID) + "?card=" + card.ID, "title": card.Title, "description": card.Description,
		"labels": card.Labels.V, "checklist": card.Checklist.V, "completed": card.Completed,
		"assigneeId": card.AssigneeID, "assigneeIds": card.AssigneeIDs, "dueDate": card.DueDate, "blockedBy": blockers,
	}, nil
}

func toolOutput(name string) schema {
	text := schema{"type": "string"}
	number := schema{"type": "integer"}
	record := schema{"type": "object"}
	rows := schema{"type": "array", "items": record}
	switch name {
	case "list_assignees":
		return toolObject(schema{"members": rows, "nextOffset": number}, "members")
	case "request_assignment":
		return toolObject(schema{"status": text, "requestId": text, "reviewUrl": text, "expiresAt": number}, "status", "requestId", "reviewUrl", "expiresAt")
	case "read_board", "search_cards", "find_available_work":
		return toolObject(schema{"board": record, "lists": rows, "cards": rows, "nextOffset": number}, "board", "lists", "cards")
	case "post_comment", "post_handoff", "report_blocker":
		return toolObject(schema{"commentId": text, "cardId": text, "revision": number}, "commentId", "cardId", "revision")
	case "read_card":
		optional := schema{"type": []string{"string", "null"}}
		ids := schema{"type": "array", "items": text}
		return toolObject(schema{
			"id": text, "boardId": text, "listId": text, "version": number, "position": text, "url": text,
			"title": text, "description": text, "labels": rows, "checklist": rows, "completed": schema{"type": "boolean"},
			"assigneeId": optional, "assigneeIds": ids, "dueDate": optional, "blockedBy": ids,
		}, "id", "boardId", "listId", "version", "position", "url", "title", "description", "labels", "checklist", "completed", "assigneeId", "dueDate", "blockedBy")
	default:
		return toolObject(schema{"card": toolOutput("read_card"), "revision": number}, "card", "revision")
	}
}
