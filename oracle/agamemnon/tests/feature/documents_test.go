package feature_test

import (
	"strings"
	"testing"

	"app/handlers/boards"
	"app/tests"
	"go.laravel.com/db"
)

func document(blocks ...payload) payload { return payload{"type": "doc", "content": blocks} }
func paragraph(inline ...payload) payload {
	p := payload{"type": "paragraph"}
	if len(inline) > 0 {
		p["content"] = inline
	}
	return p
}
func text(value string) payload { return payload{"type": "text", "text": value} }
func mention(id, name string) payload {
	return payload{"type": "mention", "attrs": payload{"memberId": id, "name": name}}
}

func TestRichDescriptionsResolveMentionsAndPreservePlainText(t *testing.T) {
	c := tests.New(t)
	signIn(t, c, "Athena")
	team := createTeam(t, c, "Olympus")
	_, peer := join(t, c, team, "Hector", "member")
	outsider := c.NewBrowser()
	signIn(t, outsider, "Hermes")
	foreign := createTeam(t, outsider, "Troy")
	view := createBoard(t, c, "kanban")
	path := "/api/boards/" + view.Board.ID
	initial := c.PostJSON(path, payload{"type": "card.create", "title": "Draft", "listId": view.Lists[0].ID}).AssertOK().JSON[frame]().Change.Card
	bold := text("Review")
	bold["marks"] = []payload{{"type": "bold"}, {"type": "italic"}, {"type": "underline"}, {"type": "highlight"}}
	code := text(" build")
	code["marks"] = []payload{{"type": "code"}}
	doc := document(
		paragraph(bold, code, payload{"type": "hardBreak"}, mention(strings.ToUpper(peer.MemberID), "Hector")),
		payload{"type": "orderedList", "attrs": payload{"start": 2, "type": nil}, "content": []payload{
			{"type": "listItem", "content": []payload{paragraph(mention(foreign.MemberID, "Hermes"))}},
			{"type": "listItem", "content": []payload{paragraph(mention(peer.MemberID, "Wrong"))}},
		}},
	)
	updated := c.PostJSON(path, patch(initial, payload{"description": doc})).AssertOK().JSON[frame]().Change.Card
	if updated.Description != "Review build\n@Hector\n@Hermes\n@Wrong" || updated.DescriptionDoc == nil {
		t.Fatalf("bad description %+v", updated)
	}
	saved := c.GetJSON(path).AssertOK().JSON[boards.Snapshot]().Cards[0]
	if saved.DescriptionDoc == nil || saved.Description != updated.Description {
		t.Fatal("rich description missing from snapshot")
	}
	nodes := saved.DescriptionDoc.V.Content
	if nodes[0].Content[0].Marks[0].Type != "bold" || nodes[0].Content[3].Attrs.MemberID != peer.MemberID || nodes[1].Attrs.Start != 2 {
		t.Fatalf("lost markup %+v", nodes)
	}
	if marks := nodes[0].Content[0].Marks; len(marks) != 4 || marks[2].Type != "underline" || marks[3].Type != "highlight" || nodes[0].Content[1].Marks[0].Type != "code" {
		t.Fatal("lost inline formatting")
	}
	for _, child := range nodes[1].Content {
		name := child.Content[0].Content[0]
		if name.Attrs != nil || name.Type != "text" {
			t.Fatalf("unverified mention survived %+v", name)
		}
	}
	updated = c.PostJSON(path, patch(updated, payload{"title": "Ready"})).AssertOK().JSON[frame]().Change.Card
	if updated.DescriptionDoc == nil || updated.DescriptionDoc.V.Content[1].Attrs.Start != 2 {
		t.Fatal("unrelated update lost the document")
	}
	cleared := c.PostJSON(path, patch(updated, payload{"description": ""})).AssertOK().JSON[frame]().Change.Card
	if cleared.Description != "" || cleared.DescriptionDoc != nil {
		t.Fatal("plain edit failed to clear rich document")
	}
	c.AssertDatabaseHas("cards", db.Values{"id": initial.ID, "description_doc": nil})
}

func TestInvalidRichDescriptionsDoNotConsumeVersions(t *testing.T) {
	c := tests.New(t)
	signIn(t, c, "Athena")
	createTeam(t, c, "Olympus")
	view := createBoard(t, c, "kanban")
	path := "/api/boards/" + view.Board.ID
	card := c.PostJSON(path, payload{"type": "card.create", "title": "Draft", "listId": view.Lists[0].ID}).AssertOK().JSON[frame]().Change.Card
	nested := paragraph(text("hello"))
	for range 5 {
		nested = payload{"type": "bulletList", "content": []payload{{"type": "listItem", "content": []payload{paragraph(), nested}}}}
	}
	for _, input := range []any{
		nil, document(), document(text("wrong placement")), document(nested), document(paragraph(text(strings.Repeat("\x01", 8000)))),
		document(paragraph(text(strings.Repeat("😀", 4001)))),
		document(paragraph(payload{"type": "text", "text": "link", "marks": []payload{{"type": "link", "href": "x"}}})),
		document(paragraph(payload{"type": "hardBreak", "content": []payload{}})),
		document(paragraph(mention("invalid", "Hector"))),
		document(payload{"type": "image", "attrs": payload{"src": "x"}}),
		document(payload{"type": "paragraph", "content": nil}),
		document(payload{"type": "bulletList", "content": []payload{paragraph(text("wrong"))}}),
		document(paragraph(payload{"type": "text", "text": "hi", "attrs": payload{"style": "x"}})),
	} {
		c.PostJSON(path, patch(card, payload{"description": input})).AssertStatus(400)
	}
	c.AssertDatabaseCount("board_events", 1).AssertDatabaseHas("cards", db.Values{"id": card.ID, "version": 1})
}
