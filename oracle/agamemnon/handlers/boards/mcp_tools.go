package boards

import (
	"context"
	"encoding/json"
	"encoding/json/jsontext"
	jsonv2 "encoding/json/v2"
	"strings"

	"app/models"
	"app/policies"
	"go.laravel.com/auth"
	"go.laravel.com/db"
	"go.laravel.com/str"
	"go.laravel.com/web"
)

// AgentResult separates the tool response from the activity shown to other viewers.
type AgentResult struct {
	Value  any
	Action string
	CardID string
}

type AgentPermissions struct {
	Edit, Comment, Assign bool
	SessionID             string
}

type schema = map[string]any

func toolObject(fields schema, required ...string) schema {
	s := schema{"type": "object", "properties": fields, "additionalProperties": false}
	if len(required) > 0 {
		s["required"] = required
	}
	return s
}

// AgentTools only advertises actions covered by this grant. The transport
// adds the board selector for multi-board connections.
func AgentTools(permissions AgentPermissions) []map[string]any {
	var tools []schema
	add := func(name, description string, input schema, read bool) {
		tools = append(tools, schema{
			"name": name, "description": description, "inputSchema": input, "outputSchema": toolOutput(name),
			"annotations": schema{"readOnlyHint": read, "openWorldHint": false},
		})
	}
	id := schema{"type": "string", "pattern": "^[0-7][0-9a-hjkmnp-tv-zA-HJKMNP-TV-Z]{25}$"}
	text := schema{"type": "string", "minLength": 1, "maxLength": 240}
	flag := schema{"type": "boolean"}
	nonnegative := schema{"type": "integer", "minimum": 0}
	version := schema{"type": "integer", "minimum": 1}
	add("read_board", "Read the authorized board, ordered lists and up to 50 card summaries. Continue with offset set to nextOffset.",
		toolObject(schema{"offset": nonnegative}), true)
	add("find_available_work", "List open, unassigned, unblocked cards in board order without claiming them. Continue with offset set to nextOffset.",
		toolObject(schema{"offset": nonnegative}), true)
	add("search_cards", "Search titles and descriptions for literal text on this board. Continue with offset set to nextOffset.",
		toolObject(schema{"query": text, "offset": nonnegative}, "query"), true)
	add("read_card", "Read a card including its version, description, assignee and checklist.",
		toolObject(schema{"id": id}, "id"), true)
	if permissions.Comment && permissions.Edit {
		add("report_blocker", "Link an open task to an open prerequisite on this board. Posts a comment and excludes the task from available work until resolved. The resolver is plain text.", toolObject(schema{"id": id, "blockerId": id, "revision": nonnegative, "reason": text, "resolver": text}, "id", "blockerId", "revision", "reason", "resolver"), false)
	}
	if permissions.Comment {
		message := schema{"type": "string", "minLength": 1, "maxLength": 4000}
		format := schema{"type": "string", "enum": []string{plainFormat, markdownFormat}}
		add("post_comment", "Post a comment visible to board readers. Plain text unless format is markdown, which renders **bold**, *italic*, `code`, ~~strike~~, - bullet and 1. numbered lists. Every other markdown construct, links and @mentions stay literal text. Use the current board revision and check the discussion before retrying.", toolObject(schema{"id": id, "revision": nonnegative, "text": message, "format": format}, "id", "revision", "text"), false)
		add("post_handoff", "Post a structured handoff as a comment. Naming the next owner does not assign or notify them.", toolObject(schema{"id": id, "revision": nonnegative, "completed": text, "verification": text, "risks": text, "nextOwner": text, "nextStep": text}, "id", "revision", "completed", "verification", "risks", "nextOwner", "nextStep"), false)
	}
	if !permissions.Edit {
		return tools
	}

	if permissions.Assign {
		add("list_assignees", "List eligible members by display name and membership ID. Use nextOffset for the next page.", toolObject(schema{"offset": nonnegative}), true)
		add("request_assignment", "Propose one assignee for an open, unblocked card with at most one current assignee. Give the review URL to the approving member. Only their confirmation in Open Board changes the assignment.", toolObject(schema{"id": id, "version": version, "assigneeId": id}, "id", "version", "assigneeId"), false)
	}
	label := toolObject(schema{
		"name":  schema{"type": "string", "minLength": 1, "maxLength": 32},
		"color": schema{"type": "string", "enum": labelColors},
	}, "name", "color")
	labels := schema{"type": "array", "maxItems": 6, "items": label}
	item := toolObject(schema{"id": id, "text": text, "done": flag}, "text", "done")
	checklist := schema{"type": "array", "maxItems": 50, "items": item}
	due := schema{"type": []string{"string", "null"}, "format": "date"}
	description := schema{"type": "string", "maxLength": 8000}
	descriptionFormat := schema{"type": "string", "enum": []string{plainFormat, markdownFormat}}
	add("create_card", "Create a card with an optional plain-text description at the current board revision. Set a markdown description with update_card afterwards. Review the board before retrying.",
		toolObject(schema{
			"listId": id, "title": text, "description": description, "revision": nonnegative, "labels": labels, "dueDate": due,
		}, "listId", "title", "revision"), false)
	add("update_card", "Patch a card at its current version. Labels and checklists replace entire arrays. "+
		"Preserve checklist IDs and omit them for new items. The description replaces the entire description: plain text unless descriptionFormat is markdown. "+
		"A description holding photos can only be edited in Open Board.",
		toolObject(schema{
			"id": id, "version": version, "title": text, "description": description, "descriptionFormat": descriptionFormat,
			"labels": labels, "completed": flag, "dueDate": due, "checklist": checklist,
		}, "id", "version"), false)
	add("move_card", "Move a card using the current board revision. Omit beforeId to append.",
		toolObject(schema{"id": id, "listId": id, "beforeId": id, "revision": nonnegative}, "id", "listId", "revision"), false)
	add("claim_card", "Assign an open, unassigned card to the approving member. Cannot reassign another person's work.",
		toolObject(schema{"id": id, "version": version}, "id", "version"), false)
	return tools
}

// RunAgentTool runs in the transaction that verified the grant. The member
// supplied by that grant is independent of any browser cookies on the request.
func RunAgentTool(ctx context.Context, memberID, boardID, name string, args json.RawMessage, permissions AgentPermissions) (AgentResult, error) {
	return agentTool(ctx, memberID, boardID, name, args, permissions, false)
}

// PendingAgentWrite validates the target before it is visible in the room.
// The actual call repeats validation against a fresh transaction.
func PendingAgentWrite(ctx context.Context, memberID, boardID, name string, args json.RawMessage, permissions AgentPermissions) (string, error) {
	result, err := agentTool(ctx, memberID, boardID, name, args, permissions, true)
	return result.CardID, err
}

func agentTool(ctx context.Context, memberID, boardID, name string, args json.RawMessage, permissions AgentPermissions, preview bool) (AgentResult, error) {
	board, err := db.SelectOne[Board](ctx, `SELECT b.*,m.id AS member_id,m.user_id AS viewer_id,m.role
        FROM boards b JOIN memberships m ON m.organization_id=b.organization_id WHERE m.id=? AND b.id=?`, memberID, boardID)
	if err != nil {
		return AgentResult{}, err
	}
	ctx = auth.WithUser(ctx, &models.User{ID: board.ViewerID})
	if err = auth.Authorize(ctx, policies.ViewBoard(board.actor(), board.OrganizationID)); err != nil {
		return AgentResult{}, err
	}

	var input object
	if len(args) == 0 {
		args = json.RawMessage("{}")
	}
	if jsonv2.Unmarshal(args, &input) != nil || input == nil {
		return AgentResult{}, web.Errorf(400, "Expected a JSON object.")
	}
	invalid := web.Errorf(400, "Invalid tool arguments.")
	switch name {
	case "list_assignees", "request_assignment":
		if !permissions.Assign || !permissions.Edit {
			return AgentResult{}, web.Errorf(403, "Assignment permission is required.")
		}
		if name == "list_assignees" {
			return agentAssignees(ctx, board, input)
		}
		return proposeAssignment(ctx, board, permissions.SessionID, input)
	case "read_board", "search_cards", "find_available_work":
		var query string
		var offset int
		if name == "search_cards" && (!input.read("query", &query) || strings.TrimSpace(query) == "" || !validTitle(query, 240)) {
			return AgentResult{}, invalid
		}
		if !input.optional("offset", &offset) || offset < 0 || len(input) != 0 {
			return AgentResult{}, invalid
		}
		return agentPage(ctx, board, query, offset, name == "find_available_work")
	case "read_card":
		var id string
		if !input.id("id", &id) || len(input) != 0 {
			return AgentResult{}, invalid
		}
		card, err := db.SelectOne[Card](ctx, "SELECT * FROM cards WHERE archived_at IS NULL AND board_id=? AND id=?", board.ID, id)
		if err != nil {
			return AgentResult{}, err
		}
		value, err := agentCard(ctx, card)
		return AgentResult{Value: value, Action: "viewing", CardID: id}, err
	}
	if name == "report_blocker" && !permissions.Edit {
		return AgentResult{}, web.Errorf(403, "Card edit access is required.")
	}
	if name == "post_comment" || name == "post_handoff" || name == "report_blocker" {
		if !permissions.Comment {
			return AgentResult{}, web.Errorf(403, "Comment access is required.")
		}
		return postAgentComment(ctx, board, name, input, preview)
	}
	if !permissions.Edit {
		return AgentResult{}, web.Errorf(403, "Card edit access is required.")
	}
	cmd, err := agentCommand(ctx, board, name, input)
	if err != nil {
		return AgentResult{}, err
	}
	if preview {
		return AgentResult{CardID: cmd.ID}, validateAgentEdit(ctx, board, cmd)
	}
	updated, err := apply(ctx, board, cmd, nil)
	if err != nil {
		return AgentResult{}, err
	}
	card := updated.Change["card"].(Card)
	action := "editing"
	if name == "claim_card" || name == "move_card" {
		action = "coordinating"
	}
	value, err := agentCard(ctx, card)
	return AgentResult{Value: map[string]any{"card": value, "revision": updated.Board.Revision}, Action: action, CardID: card.ID}, err
}

func validateAgentEdit(ctx context.Context, board Board, cmd command) error {
	if err := auth.Authorize(ctx, policies.ChangeBoard(board.actor(), board.OrganizationID, cmd.Type)); err != nil {
		return err
	}
	if cmd.ListID != "" {
		if _, err := db.SelectOne[string](ctx, "SELECT id FROM lists WHERE board_id=? AND id=?", board.ID, cmd.ListID); err != nil {
			return err
		}
	}
	if cmd.ID != "" {
		version, err := db.SelectOne[int64](ctx, "SELECT version FROM cards WHERE archived_at IS NULL AND board_id=? AND id=?", board.ID, cmd.ID)
		if err != nil {
			return err
		}
		if cmd.Type == "card.move" {
			if cmd.BeforeID != "" {
				_, err = position(ctx, board.ID, cmd.ListID, cmd.ID, cmd.BeforeID)
			}
			return err
		}
		if version != cmd.Version {
			return web.Errorf(409, "Card changed. Read the current version (%d) before retrying.", version)
		}
	}
	var card Card
	if err := cmd.Fields.description(ctx, board.OrganizationID, &card); err != nil {
		return err
	}
	return cmd.Fields.applyTo(&card, cmd.Type == "card.create")
}

// Keep discovery and claiming in agreement, including when a prerequisite reopens.
const openBlockers = ` FROM comments r JOIN cards p ON p.id=r.blocker_id
 WHERE r.card_id=c.id AND p.board_id=c.board_id AND p.completed=0 AND p.archived_at IS NULL`
const availableCard = `c.completed=0 AND c.assignee_id IS NULL AND NOT EXISTS(SELECT 1` + openBlockers + `)`

func agentPage(ctx context.Context, board Board, query string, offset int, available bool) (AgentResult, error) {
	lists, err := listsFor(ctx, board.ID)
	if err != nil {
		return AgentResult{}, err
	}
	type summary struct {
		URL         string            `json:"url"`
		BlockedBy   db.JSON[[]string] `json:"blockedBy"`
		ID          string            `json:"id"`
		ListID      string            `json:"listId"`
		Title       string            `json:"title"`
		Version     int64             `json:"version"`
		Completed   bool              `json:"completed"`
		AssigneeIDs db.JSON[[]string] `json:"assigneeIds"`
		AssigneeID  *string           `json:"assigneeId"`
		DueDate     *string           `json:"dueDate"`
	}
	cards, err := db.Select[summary](ctx, `SELECT c.id,c.list_id,c.title,c.version,c.completed,c.assignee_id,c.assignee_ids,c.due_date,
        (SELECT json_group_array(p.id ORDER BY p.id)`+openBlockers+`) AS blocked_by
        FROM cards c JOIN lists l ON l.id=c.list_id WHERE c.archived_at IS NULL AND c.board_id=?
        AND (NOT ? OR (`+availableCard+`))
        AND (?='' OR instr(lower(c.title),lower(?))>0 OR instr(lower(c.description),lower(?))>0)
        ORDER BY l.position,c.position LIMIT 51 OFFSET ?`, board.ID, available, query, query, query, offset)
	if err != nil {
		return AgentResult{}, err
	}
	url := agentBoardURL(ctx, board.ID)
	if cards == nil {
		cards = []summary{}
	}
	if lists == nil {
		lists = []List{}
	}
	for i := range cards {
		cards[i].URL = url + "?card=" + cards[i].ID
	}
	page := map[string]any{"board": map[string]any{"id": board.ID, "title": board.Title, "revision": board.Revision, "url": url}, "lists": lists, "cards": cards}
	if len(cards) > 50 {
		page["cards"] = cards[:50]
		page["nextOffset"] = offset + 50
	}
	return AgentResult{Value: page, Action: "viewing"}, nil
}

func agentCommand(ctx context.Context, board Board, name string, input object) (command, error) {
	var cmd command
	invalid := web.Errorf(400, "Invalid tool arguments.")
	switch name {
	case "create_card", "move_card":
		// Moves do not increment card versions. The board revision also
		// protects against a second create if the first reply is lost.
		var rev int64
		if _, supplied := input["type"]; supplied || !input.read("revision", &rev) {
			return command{}, invalid
		}
		if rev != board.Revision {
			return command{}, web.Errorf(409, "Review the latest board revision (%d) before retrying.", board.Revision)
		}
		if name == "move_card" {
			input["type"] = jsontext.Value(`"card.move"`)
			if raw, ok := input["beforeId"]; ok && raw.Kind() != '"' {
				return command{}, invalid
			} else if !ok {
				input["beforeId"] = jsontext.Value("null")
			}
		} else {
			input["type"] = jsontext.Value(`"card.create"`)
		}
		if !cmd.parse(input) {
			return command{}, invalid
		}
		for k, data := range cmd.Fields {
			if k != "labels" && k != "dueDate" && !(k == "description" && data.Kind() == '"') {
				return command{}, invalid
			}
		}
	case "update_card", "claim_card":
		cmd.Type = "card.update"
		if !input.id("id", &cmd.ID) || !input.read("version", &cmd.Version) || cmd.Version < 1 {
			return command{}, invalid
		}
		if name == "claim_card" {
			if len(input) != 0 {
				return command{}, invalid
			}
			free, err := db.SelectOne[bool](ctx, "SELECT "+availableCard+" FROM cards c WHERE c.board_id=? AND c.id=? AND c.archived_at IS NULL", board.ID, cmd.ID)
			if err != nil {
				return command{}, err
			}
			if !free {
				return command{}, web.Errorf(409, "This card is completed, blocked or already assigned.")
			}
			input["assigneeId"], _ = json.Marshal(board.MemberID)
		} else {
			described, err := agentDescription(input)
			if err != nil {
				return command{}, err
			}
			if err := agentPatch(ctx, board.ID, cmd.ID, input, described); err != nil {
				return command{}, err
			}
		}
		cmd.Fields = input
	default:
		return command{}, web.Errorf(400, "Unknown board tool.")
	}
	return cmd, nil
}

// agentDescription turns a markdown description into the document the editor
// authors, so a tool can send formatting the board actually renders. It answers
// whether it converted, because only then may the description be an object.
func agentDescription(fields object) (bool, error) {
	var format string
	if !fields.optional("descriptionFormat", &format) {
		return false, web.Errorf(400, "Choose plain or markdown for the description.")
	}
	switch format {
	case "", plainFormat:
		return false, nil
	case markdownFormat:
	default:
		return false, web.Errorf(400, "Choose plain or markdown for the description.")
	}
	raw, ok := fields["description"]
	if !ok {
		return false, web.Errorf(400, "Send a description with the markdown format.")
	}
	var text string
	if jsonv2.Unmarshal(raw, &text) != nil {
		return false, web.Errorf(400, "Send description text with the markdown format.")
	}
	text = strings.ReplaceAll(strings.TrimSpace(text), "\r\n", "\n")
	// Removing every character removes the description, as plain text does.
	if text == "" {
		fields["description"] = jsontext.Value(`""`)
		return false, nil
	}
	encoded, err := json.Marshal(markdownDocument(text))
	if err != nil {
		return false, err
	}
	fields["description"] = encoded
	return true, nil
}

func agentPatch(ctx context.Context, boardID, cardID string, fields object, descriptionDoc bool) error {
	invalid := web.Errorf(400, "Invalid card fields.")
	if len(fields) == 0 {
		return invalid
	}
	for key, data := range fields {
		switch key {
		case "title", "completed", "labels", "dueDate":
		case "description":
			if data.Kind() != '"' && !(descriptionDoc && data.Kind() == '{') {
				return invalid
			}
			// The ordinary editor can remove attachments by replacing the document.
			// A plain-text tool cannot represent or safely retain embedded photos.
			card, err := db.SelectOne[Card](ctx, "SELECT * FROM cards WHERE archived_at IS NULL AND board_id=? AND id=?", boardID, cardID)
			if err != nil {
				return err
			}
			if card.DescriptionDoc != nil && len(card.DescriptionDoc.V.photoIDs()) != 0 {
				return web.Errorf(409, "Edit descriptions with photos in Open Board.")
			}
		case "checklist":
			var rows []object
			if data.Kind() != '[' || jsonv2.Unmarshal(data, &rows) != nil || len(rows) > 50 {
				return invalid
			}
			for _, row := range rows {
				if row == nil {
					return invalid
				}
				if _, ok := row["id"]; !ok {
					row["id"], _ = json.Marshal(str.ULID())
				}
			}
			encoded, err := jsonv2.Marshal(rows)
			if err != nil {
				return err
			}
			fields[key] = encoded
		default:
			return invalid
		}
	}
	return nil
}
