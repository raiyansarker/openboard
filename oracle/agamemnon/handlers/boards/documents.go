package boards

import (
	"context"
	"encoding/json/v2"
	"slices"
	"strings"
	"unicode/utf16"

	"app/models"
	"go.laravel.com/db"
	"go.laravel.com/web"
)

// Only the supported ProseMirror subset is stored. No arbitrary HTML,
// link destinations or client-provided rendering attributes survive.
type Document struct {
	Type    string `json:"type"`
	Content []Node `json:"content"`
}

type Node struct {
	Type    string      `json:"type"`
	Content []Node      `json:"content,omitempty"`
	Text    string      `json:"text,omitempty"`
	Marks   []Mark      `json:"marks,omitempty"`
	Attrs   *Attributes `json:"attrs,omitempty"`
}

type Mark struct {
	Type string `json:"type"`
}

type Attributes struct {
	Start    int    `json:"start,omitzero"`
	MemberID string `json:"memberId,omitzero"`
	Name     string `json:"name,omitzero"`
	// Photos carry only their stored identifier. The browser builds the
	// same-origin path, so no client-supplied URL is ever persisted.
	ID  string `json:"id,omitzero"`
	Alt string `json:"alt,omitzero"`
}

func (o object) description(ctx context.Context, org string, card *Card) error {
	raw, ok := o["description"]
	if !ok {
		return nil
	}
	if raw.Kind() == '"' {
		if !o.read("description", &card.Description) || (card.Description != "" && !validTitle(card.Description, 8000)) {
			return web.Errorf(400, "Enter a description of up to 8,000 characters.")
		}
		card.DescriptionDoc = nil
		return nil
	}
	var data object
	if !o.read("description", &data) {
		return web.Errorf(400, "Invalid description.")
	}
	doc, text, err := readDocument(ctx, org, data)
	if err != nil {
		return err
	}
	card.Description = text
	card.DescriptionDoc = &db.JSON[Document]{V: doc}
	return nil
}

func readDocument(ctx context.Context, org string, data object) (Document, string, error) {
	var doc Document
	if !data.read("type", &doc.Type) || doc.Type != "doc" || !data.children("doc", 4, &doc.Content) || len(data) != 0 {
		return Document{}, "", web.Errorf(400, "Unsupported document formatting.")
	}
	if err := doc.resolveMentions(ctx, org); err != nil {
		return Document{}, "", err
	}
	if len(doc.photoIDs()) > documentPhotos {
		return Document{}, "", web.Errorf(400, "Add up to 6 photos.")
	}
	text := nodeText(doc.Content, "\n")
	if text != "" && !validTitle(text, 8000) {
		return Document{}, "", web.Errorf(400, "Use up to 8,000 characters.")
	}
	encoded, err := json.Marshal(doc)
	if err != nil {
		return Document{}, "", err
	}
	if !validTitle(string(encoded), 48000) {
		return Document{}, "", web.Errorf(400, "Reduce the amount of formatting.")
	}
	return doc, text, nil
}

func (o object) children(parent string, depth int, dest *[]Node) bool {
	var rows []object
	if parent == "paragraph" {
		if !o.optional("content", &rows) {
			return false
		}
	} else if !o.read("content", &rows) || len(rows) == 0 {
		return false
	}
	children := make([]Node, len(rows))
	for i, row := range rows {
		n := &children[i]
		if !row.read("type", &n.Type) {
			return false
		}
		switch parent {
		case "paragraph":
			if !row.inline(n) {
				return false
			}
		case "bulletList", "orderedList":
			if n.Type != "listItem" || !row.children(n.Type, depth, &n.Content) {
				return false
			}
		case "listItem", "doc":
			if parent == "listItem" && i == 0 && n.Type != "paragraph" {
				return false
			}
			switch n.Type {
			case "paragraph":
				if !row.children(n.Type, depth, &n.Content) {
					return false
				}
			case "bulletList", "orderedList":
				if depth == 0 || !row.children(n.Type, depth-1, &n.Content) {
					return false
				}
				if _, present := row["attrs"]; present && n.Type == "orderedList" {
					var attrs object
					n.Attrs = &Attributes{}
					if !row.read("attrs", &attrs) || !attrs.read("start", &n.Attrs.Start) || n.Attrs.Start < 1 || n.Attrs.Start > 999999999 {
						return false
					}
					if raw, ok := attrs["type"]; ok && raw.Kind() == 'n' {
						delete(attrs, "type")
					}
					if len(attrs) != 0 {
						return false
					}
				}
			case "image":
				var attrs object
				n.Attrs = &Attributes{}
				// Alt text is optional and a stored document omits an empty one,
				// so a document must read back the same way it was written.
				if !row.read("attrs", &attrs) || !attrs.id("id", &n.Attrs.ID) {
					return false
				}
				if _, present := attrs["alt"]; present && !attrs.read("alt", &n.Attrs.Alt) {
					return false
				}
				if !validAlt(n.Attrs.Alt) || len(attrs) != 0 {
					return false
				}
			default:
				return false
			}
		default:
			return false
		}
		if len(row) != 0 {
			return false
		}
	}
	*dest = children
	return true
}

// Alt text is optional but bounded, and never carries control characters.
func validAlt(alt string) bool {
	return !strings.ContainsRune(alt, 0) && len(utf16.Encode([]rune(alt))) <= 160
}

func (o object) inline(n *Node) bool {
	switch n.Type {
	case "hardBreak":
		return true
	case "text":
		if !o.read("text", &n.Text) || n.Text == "" {
			return false
		}
	case "mention":
		var attrs object
		n.Attrs = &Attributes{}
		if !o.read("attrs", &attrs) || !attrs.id("memberId", &n.Attrs.MemberID) ||
			!attrs.read("name", &n.Attrs.Name) || !validTitle(n.Attrs.Name, 80) || len(attrs) != 0 {
			return false
		}
	default:
		return false
	}
	if !o.optional("marks", &n.Marks) || len(n.Marks) > 6 {
		return false
	}
	for _, mark := range n.Marks {
		switch mark.Type {
		case "bold", "italic", "strike", "underline", "code", "highlight":
		default:
			return false
		}
	}
	return true
}

func nodeText(nodes []Node, sep string) string {
	parts := make([]string, len(nodes))
	for i, n := range nodes {
		switch n.Type {
		case "text":
			parts[i] = n.Text
		case "mention":
			parts[i] = "@" + n.Attrs.Name
		case "hardBreak":
			parts[i] = "\n"
		case "paragraph":
			parts[i] = nodeText(n.Content, "")
		default:
			parts[i] = nodeText(n.Content, "\n")
		}
	}
	return strings.Join(parts, sep)
}

func walk(nodes []Node, visit func(*Node)) {
	for i := range nodes {
		visit(&nodes[i])
		walk(nodes[i].Content, visit)
	}
}

func (doc Document) mentions() []string {
	var ids []string
	walk(doc.Content, func(n *Node) {
		if n.Type == "mention" && !slices.Contains(ids, n.Attrs.MemberID) {
			ids = append(ids, n.Attrs.MemberID)
		}
	})
	return ids
}

// Keep the visible text of stale mentions without attributing them to
// another person or exposing a foreign membership identifier.
func (doc Document) resolveMentions(ctx context.Context, org string) error {
	ids := doc.mentions()
	if len(ids) == 0 {
		return nil
	}
	names, err := mentionNames(ctx, org, ids)
	if err != nil {
		return err
	}
	doc.retainMentions(names)
	return nil
}

func mentionNames(ctx context.Context, org string, ids []string) (map[string]string, error) {
	type member struct{ ID, Name, Email string }
	people, err := db.Select[member](ctx, `SELECT m.id,u.name,u.email FROM memberships m JOIN users u ON u.id=m.user_id
        WHERE m.organization_id=? AND m.id IN (SELECT value FROM json_each(?))`, org, db.JSON[[]string]{V: ids})
	if err != nil {
		return nil, err
	}
	names := map[string]string{}
	for _, person := range people {
		names[person.ID] = displayName(&models.User{Name: person.Name, Email: person.Email})
	}
	return names, nil
}

func (doc Document) retainMentions(names map[string]string) {
	walk(doc.Content, func(n *Node) {
		if n.Type == "mention" && names[n.Attrs.MemberID] != n.Attrs.Name {
			n.Type = "text"
			n.Text = "@" + n.Attrs.Name
			n.Attrs = nil
		}
	})
}
