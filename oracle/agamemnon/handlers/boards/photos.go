package boards

import (
	"context"
	"encoding/json/v2"
	"io"
	"mime"
	"os"
	"slices"
	"strings"

	"app/media"
	"go.laravel.com/date"
	"go.laravel.com/db"
	"go.laravel.com/str"
	"go.laravel.com/web"
)

const photoLimit = 512 << 10
const documentPhotos = 6
const UploadLimit = (documentPhotos+1)*photoLimit + (144 << 10)

type photo struct {
	ID   string
	Mime string
	Data []byte
}

func (cmd *command) load(r *web.Request) *web.Response {
	var input object
	contentType, _, _ := mime.ParseMediaType(r.Header.Get("Content-Type"))
	if contentType != "multipart/form-data" {
		if failure := body(r, &input); failure != nil {
			return failure
		}
		if !cmd.parse(input) || cmd.Type == "board.cover" {
			return problem(400, "Unsupported or invalid board command.")
		}
		return nil
	}
	type upload struct {
		Command string        `json:"command"`
		Photos  []*web.Upload `json:"photos"`
	}
	form, err := r.Bind[upload]()
	if err != nil {
		return web.Fail(err)
	}
	if len(form.Command) > 128<<10 {
		return problem(413, "Command too large.")
	}
	if len(form.Photos) == 0 || len(form.Photos) > documentPhotos+1 || json.Unmarshal([]byte(form.Command), &input) != nil || !cmd.parse(input) {
		return problem(400, "Invalid photo upload.")
	}
	switch cmd.Type {
	case "card.create", "board.cover":
		if len(form.Photos) != 1 {
			return problem(400, "Choose a single cover photo.")
		}
	case "card.update", "comment.create":
	default:
		return problem(400, "This action does not accept photos.")
	}
	seen := map[string]bool{}
	for _, upload := range form.Photos {
		if upload == nil {
			return problem(400, "Missing image.")
		}
		id := strings.ToLower(upload.Name)
		if !validID(id) || seen[id] {
			return problem(400, "Each photo needs a distinct ID.")
		}
		seen[id] = true
		if upload.Size > photoLimit {
			return problem(413, "Photo is too large.")
		}
		data, err := os.ReadFile(upload.Path())
		if err != nil {
			return web.Fail(err)
		}
		mime := media.ImageType(data, 16<<20)
		if mime == "" {
			return problem(415, "Choose a valid JPEG, PNG or WebP photo.")
		}
		cmd.photos = append(cmd.photos, photo{ID: id, Mime: mime, Data: data})
	}
	return nil
}

func (doc Document) photoIDs() []string {
	ids := []string{}
	walk(doc.Content, func(node *Node) {
		if node.Type == "image" {
			ids = append(ids, node.Attrs.ID)
		}
	})
	return ids
}

// Images may be retained only on the same card and in the same document.
// All new uploads must be referenced by the submitted card or comment.
func (cmd command) storePhotos(ctx context.Context, cardID string, commentID *string, keep []string) error {
	if keep == nil {
		keep = []string{}
	}
	for _, upload := range cmd.photos {
		if !slices.Contains(keep, upload.ID) {
			return web.Errorf(400, "Remove unreferenced uploads.")
		}
		_, err := db.Exec(ctx, "INSERT INTO photos(id,card_id,comment_id,mime,data) VALUES(?,?,?,?,?)", upload.ID, cardID, commentID, upload.Mime, upload.Data)
		if db.IsUniqueViolation(err) {
			return web.Errorf(409, "This photo ID is already in use.")
		}
		if err != nil {
			return err
		}
	}
	if len(keep) > 0 {
		found, err := db.SelectOne[int](ctx, `SELECT count(*) FROM json_each(?) ids
   WHERE EXISTS(SELECT 1 FROM photos p WHERE p.id=ids.value AND p.card_id=? AND p.comment_id IS ?)`, db.JSON[[]string]{V: keep}, cardID, commentID)
		if err != nil {
			return err
		}
		if found != len(keep) {
			return web.Errorf(400, "Attach the missing photo before saving.")
		}
	}
	if commentID != nil {
		return nil
	}
	_, err := db.Exec(ctx, `DELETE FROM photos WHERE card_id=? AND comment_id IS NULL AND id NOT IN (SELECT value FROM json_each(?))`, cardID, db.JSON[[]string]{V: keep})
	return err
}

func (cmd command) finishCard(ctx context.Context, board Board, previous, card Card) (Card, error) {
	if card.PhotoCover != nil && (previous.PhotoCover == nil || *previous.PhotoCover != *card.PhotoCover) &&
		!slices.ContainsFunc(cmd.photos, func(item photo) bool { return item.ID == *card.PhotoCover }) {
		return Card{}, web.Errorf(400, "Attach the new cover photo before saving.")
	}
	var keep []string
	if card.DescriptionDoc != nil {
		keep = card.DescriptionDoc.V.photoIDs()
	}
	if card.PhotoCover != nil {
		keep = append(keep, *card.PhotoCover)
	}
	if len(keep) > 0 || len(cmd.photos) > 0 || previous.DescriptionDoc != nil || previous.PhotoCover != nil {
		if err := cmd.storePhotos(ctx, card.ID, nil, keep); err != nil {
			return Card{}, err
		}
	}
	return card, cmd.inboxes.cardSaved(ctx, board, previous, card)
}

func (cmd command) changeCover(ctx context.Context, board *Board) error {
	if cmd.Type == "board.cover.remove" {
		board.CoverVersion = nil
		_, err := db.Exec(ctx, "DELETE FROM board_covers WHERE board_id=?", board.ID)
		return err
	}
	if len(cmd.photos) != 1 {
		return web.Errorf(400, "Attach one cover image.")
	}
	version := date.Now(ctx).UnixMilli()
	if board.CoverVersion != nil {
		version = max(version, *board.CoverVersion+1)
	}
	board.CoverVersion = &version
	file := cmd.photos[0]
	_, err := db.Exec(ctx, `INSERT INTO board_covers(id,board_id,mime,data) VALUES(?,?,?,?)
 ON CONFLICT(board_id) DO UPDATE SET mime=excluded.mime,data=excluded.data`, str.ULID(), board.ID, file.Mime, file.Data)
	return err
}

func Cover(r *web.Request) *web.Response { return imageResponse(r, scoped, "cover", "") }
func Photo(r *web.Request) *web.Response {
	return imageResponse(r, scoped, r.PathValue("photo"), r.PathValue("card"))
}
func PublicMedia(r *web.Request) *web.Response {
	return imageResponse(r, publication, r.PathValue("file"), "")
}
func GuestMedia(r *web.Request) *web.Response {
	return imageResponse(r, guestBoard, r.PathValue("file"), "")
}

func imageResponse(r *web.Request, lookup shareLookup, file, card string) *web.Response {
	file = strings.ToLower(file)
	if file != "cover" && !validID(file) {
		return web.Abort(404)
	}
	var image photo
	err := db.Transaction(r, func(ctx context.Context) error {
		board, err := lookup(ctx, r)
		if err != nil {
			return err
		}
		if file == "cover" {
			image, err = db.SelectOne[photo](ctx, "SELECT mime,data FROM board_covers WHERE board_id=?", board.ID)
		} else {
			image, err = db.SelectOne[photo](ctx, `SELECT p.mime,p.data FROM photos p JOIN cards c ON c.id=p.card_id
       WHERE p.id=? AND c.board_id=? AND (?='' OR p.card_id=?)`, file, board.ID, card, card)
		}
		return err
	})
	if err != nil {
		return result(nil, err)
	}
	return web.Stream(func(w io.Writer) error { _, err := w.Write(image.Data); return err }).
		WithHeader("Content-Type", image.Mime).WithHeader("X-Content-Type-Options", "nosniff").
		WithHeader("Content-Disposition", "inline").WithHeader("Referrer-Policy", "no-referrer").
		WithHeader("Cross-Origin-Resource-Policy", "same-origin")
}
