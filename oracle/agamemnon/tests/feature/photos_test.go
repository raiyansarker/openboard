package feature_test

import (
	"bytes"
	"encoding/json"
	"image"
	"image/color"
	"image/png"
	"net/url"
	"strings"
	"testing"

	"app/handlers/boards"
	"app/tests"
	"go.laravel.com/laraveltest"
	"go.laravel.com/str"
	"go.laravel.com/webtest"
)

// A small opaque square proves the bytes round-trip and exercises the real
// decoder without a bulky fixture.
func picture(t *testing.T, side int) []byte {
	t.Helper()
	var buffer bytes.Buffer
	sheet := image.NewRGBA(image.Rect(0, 0, side, side))
	sheet.SetRGBA(0, 0, color.RGBA{R: 24, G: 96, B: 168, A: 255})
	if err := png.Encode(&buffer, sheet); err != nil {
		t.Fatalf("encoding a test photo: %v", err)
	}
	return buffer.Bytes()
}

// upload posts the multipart shape Odysseus sends: the command as JSON and
// each file named by the photo ID it belongs to.
func upload(t *testing.T, c *laraveltest.Client, path string, command payload, files ...webtest.File) *webtest.Response {
	t.Helper()
	encoded, err := json.Marshal(command)
	if err != nil {
		t.Fatalf("encoding the command: %v", err)
	}
	return c.Upload(path, url.Values{"command": {string(encoded)}}, files...)
}

func attached(id string, content []byte) webtest.File {
	return webtest.File{Field: "photos[]", Name: id, Content: content}
}

func photoIn(id, alt string) payload {
	return payload{"type": "image", "attrs": payload{"id": id, "alt": alt}}
}

func newCard(t *testing.T, c *laraveltest.Client, path string, list string) boards.Card {
	t.Helper()
	return c.PostJSON(path, payload{"type": "card.create", "listId": list, "title": "Draft"}).
		AssertOK().JSON[frame]().Change.Card
}

func TestBoardCoverStoresAndRemovesAnUploadedPicture(t *testing.T) {
	c := tests.New(t)
	signIn(t, c, "Athena")
	createTeam(t, c, "Olympus")
	view := createBoard(t, c, "blank")
	path := "/api/boards/" + view.Board.ID
	image := picture(t, 8)

	ack := upload(t, c, path, payload{"type": "board.cover"}, attached(str.ULID(), image)).AssertOK().JSON[frame]()
	if ack.Change.Kind != "board.update" || ack.Board.CoverVersion == nil {
		t.Fatalf("cover was not recorded %+v", ack)
	}
	// The cover lives on the storage disk, so the API points the browser at the
	// object instead of streaming it.
	served := c.Get(path + "/cover").AssertStatus(302)
	if served.Header.Get("Location") == "" {
		t.Fatalf("cover did not redirect to its object")
	}

	c.PostJSON(path, payload{"type": "board.cover.remove"}).AssertOK()
	c.Get(path + "/cover").AssertStatus(404)
}

func TestCardPhotosAreStoredOnlyWhileTheDocumentReferencesThem(t *testing.T) {
	c := tests.New(t)
	signIn(t, c, "Athena")
	createTeam(t, c, "Olympus")
	view := createBoard(t, c, "kanban")
	path := "/api/boards/" + view.Board.ID
	card := newCard(t, c, path, view.Lists[0].ID)
	id := str.ULID()
	image := picture(t, 8)
	doc := payload{"type": "doc", "content": []payload{photoIn(id, "Rough sketch")}}

	saved := upload(t, c, path, patch(card, payload{"description": doc}), attached(id, image)).
		AssertOK().JSON[frame]().Change.Card
	if saved.DescriptionDoc == nil || len(saved.DescriptionDoc.V.Content) != 1 || saved.DescriptionDoc.V.Content[0].Attrs.ID != id {
		t.Fatalf("photo missing from the stored document %+v", saved.DescriptionDoc)
	}
	// A photo carries only its id and alt text. json/v2 renders a zero int even
	// with omitempty, and a stray "start":0 on an image comes back to this API
	// as an unsupported attribute on the next save.
	if stored, err := json.Marshal(saved.DescriptionDoc.V); err != nil || strings.Contains(string(stored), "start") {
		t.Fatalf("stored document carries a zero attribute %s (err %v)", stored, err)
	}
	// The upload went to the disk, so reading it answers with where it lives.
	if served := c.Get(path + "/cards/" + saved.ID + "/photos/" + id).AssertStatus(302); served.Header.Get("Location") == "" {
		t.Fatalf("photo did not redirect to its object")
	}
	if len(image) == 0 {
		t.Fatalf("photo fixture is empty")
	}

	// Dropping the node releases the bytes instead of leaking them.
	c.PostJSON(path, patch(saved, payload{"description": payload{"type": "doc",
		"content": []payload{paragraph(text("No sketch"))}}})).AssertOK()
	c.Get(path + "/cards/" + saved.ID + "/photos/" + id).AssertStatus(404)
}

func TestCardPhotoCoverMustArriveWithTheEdit(t *testing.T) {
	c := tests.New(t)
	signIn(t, c, "Athena")
	createTeam(t, c, "Olympus")
	view := createBoard(t, c, "kanban")
	path := "/api/boards/" + view.Board.ID
	card := newCard(t, c, path, view.Lists[0].ID)
	id := str.ULID()
	doc := payload{"type": "doc", "content": []payload{photoIn(id, "")}}

	saved := upload(t, c, path, patch(card, payload{"description": doc}), attached(id, picture(t, 8))).
		AssertOK().JSON[frame]().Change.Card
	// Naming a photo as the cover without re-sending it would let a stale
	// editor claim an upload made by someone else.
	upload(t, c, path, patch(saved, payload{"photoCover": str.ULID()}), attached(str.ULID(), picture(t, 8))).
		AssertStatus(400)
	if stored := c.GetJSON(path).AssertOK().JSON[boards.Snapshot]().Cards[0]; stored.PhotoCover != nil {
		t.Fatalf("rejected cover was still saved %+v", stored.PhotoCover)
	}
}

func TestPhotoOnlyCommentsKeepTheirImage(t *testing.T) {
	c := tests.New(t)
	signIn(t, c, "Athena")
	createTeam(t, c, "Olympus")
	view := createBoard(t, c, "kanban")
	path := "/api/boards/" + view.Board.ID
	card := newCard(t, c, path, view.Lists[0].ID)
	id := str.ULID()

	// The editor treats a photo without text as a real message.
	upload(t, c, path, payload{"type": "comment.create", "cardId": card.ID,
		"body": payload{"type": "doc", "content": []payload{photoIn(id, "Bug")}}}, attached(id, picture(t, 8))).
		AssertOK()
	c.Get(path + "/cards/" + card.ID + "/photos/" + id).AssertStatus(302)
}

func TestPhotoUploadsRejectInvalidFilesAndCommands(t *testing.T) {
	c := tests.New(t)
	signIn(t, c, "Athena")
	createTeam(t, c, "Olympus")
	view := createBoard(t, c, "kanban")
	path := "/api/boards/" + view.Board.ID
	card := newCard(t, c, path, view.Lists[0].ID)
	doc := payload{"type": "doc", "content": []payload{paragraph(text("Review"))}}

	cases := []struct {
		name    string
		command payload
		files   []webtest.File
		status  int
	}{
		{"not an image", payload{"type": "board.cover"}, []webtest.File{attached(str.ULID(), []byte("GIF89a"))}, 415},
		{"oversized", payload{"type": "board.cover"}, []webtest.File{attached(str.ULID(), bytes.Repeat([]byte{0}, 512*1024+1))}, 413},
		{"unsupported command", payload{"type": "list.create", "title": "Ideas", "color": "teal"}, []webtest.File{attached(str.ULID(), picture(t, 4))}, 400},
		{"two covers", payload{"type": "card.create", "listId": view.Lists[0].ID, "title": "Draft"},
			[]webtest.File{attached(str.ULID(), picture(t, 4)), attached(str.ULID(), picture(t, 4))}, 400},
		{"duplicate ids", payload{"type": "card.update", "id": card.ID, "version": card.Version,
			"fields": payload{"description": doc}},
			[]webtest.File{attached(str.ULID(), picture(t, 4)), attached(strings.ToUpper(str.ULID()), picture(t, 4))}, 400},
		{"unreferenced", payload{"type": "comment.create", "cardId": card.ID,
			"body": payload{"type": "doc", "content": []payload{paragraph(text("Review"))}}},
			[]webtest.File{attached(str.ULID(), picture(t, 4))}, 400},
	}
	for _, test := range cases {
		if got := upload(t, c, path, test.command, test.files...).Status; got != test.status {
			t.Fatalf("%s: wanted %d, got %d", test.name, test.status, got)
		}
	}

	// A cover needs bytes, so the JSON endpoint refuses the command outright.
	c.PostJSON(path, payload{"type": "board.cover"}).AssertStatus(400)
	// Images are blocks of their own, never inline runs of text.
	c.PostJSON(path, patch(card, payload{"description": payload{"type": "doc", "content": []payload{
		payload{"type": "paragraph", "content": []payload{photoIn(str.ULID(), "")}},
	}}})).AssertStatus(400)
	// A photo the board never uploaded cannot be referenced from a document.
	c.PostJSON(path, patch(card, payload{"description": payload{"type": "doc", "content": []payload{
		photoIn(str.ULID(), ""),
	}}})).AssertStatus(400)
}
