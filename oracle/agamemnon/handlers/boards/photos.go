package boards

import (
	"context"
	"encoding/json/v2"
	"io"
	"mime"
	"os"
	"slices"
	"strings"
	"time"

	"app/media"
	"go.laravel.com/date"
	"go.laravel.com/db"
	"go.laravel.com/storage"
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
	Key  *string
}

// mediaURL places a stored object where the browser can fetch it. A link is
// signed when the disk can sign, because a bucket is private by default and an
// unsigned address would answer 400; a public disk still answers with its own
// address. Either way the bytes travel from the bucket to the browser, never
// through this process, and the signature is minted when it is needed rather
// than stored, so a row never holds an expired link.
func mediaURL(ctx context.Context, key string) (string, error) {
	disk := storage.From(ctx)
	if link, err := disk.TemporaryURL(ctx, key, mediaLinkLifetime); err == nil {
		return link, nil
	}
	return disk.URL(ctx, key)
}

// mediaLinkLifetime outlives a board a person leaves open.
const mediaLinkLifetime = 12 * time.Hour

// putMedia stores an upload under key.
func putMedia(ctx context.Context, key string, data []byte) error {
	return storage.From(ctx).Put(ctx, key, data)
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
		key := "photos/" + cardID + "/" + upload.ID
		if err := putMedia(ctx, key, upload.Data); err != nil {
			return err
		}
		_, err := db.Exec(ctx, "INSERT INTO photos(id,card_id,comment_id,mime,key) VALUES(?,?,?,?,?)",
			upload.ID, cardID, commentID, upload.Mime, key)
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
	return forgetPhotos(ctx, cardID, keep)
}

// forgetPhotos drops the uploads a card no longer references, and the objects
// behind them, so a bucket does not fill with files nothing points at.
func forgetPhotos(ctx context.Context, cardID string, keep []string) error {
	gone, err := db.Select[string](ctx, `SELECT key FROM photos WHERE card_id=? AND comment_id IS NULL
        AND key IS NOT NULL AND id NOT IN (SELECT value FROM json_each(?))`, cardID, db.JSON[[]string]{V: keep})
	if err != nil {
		return err
	}
	if _, err := db.Exec(ctx, `DELETE FROM photos WHERE card_id=? AND comment_id IS NULL
        AND id NOT IN (SELECT value FROM json_each(?))`, cardID, db.JSON[[]string]{V: keep}); err != nil {
		return err
	}
	if len(gone) == 0 {
		return nil
	}
	// A file that is already gone is not worth failing the save over.
	_ = storage.From(ctx).DeleteMany(ctx, gone)
	return nil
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
	key := "covers/" + board.ID + "/" + str.ULID()
	if err := putMedia(ctx, key, file.Data); err != nil {
		return err
	}
	_, err := db.Exec(ctx, `INSERT INTO board_covers(id,board_id,mime,key) VALUES(?,?,?,?)
 ON CONFLICT(board_id) DO UPDATE SET mime=excluded.mime,key=excluded.key`,
		str.ULID(), board.ID, file.Mime, key)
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
			image, err = db.SelectOne[photo](ctx, "SELECT mime,data,key FROM board_covers WHERE board_id=?", board.ID)
		} else {
			image, err = db.SelectOne[photo](ctx, `SELECT p.mime,p.data,p.key FROM photos p JOIN cards c ON c.id=p.card_id
       WHERE p.id=? AND c.board_id=? AND (?='' OR p.card_id=?)`, file, board.ID, card, card)
		}
		return err
	})
	if err != nil {
		return result(nil, err)
	}
	// A row written to the disk answers with a signed address; only rows from
	// before the disk existed still carry their bytes.
	if image.Key != nil {
		link, err := mediaURL(r, *image.Key)
		if err != nil {
			return web.Fail(err)
		}
		return web.Redirect(link)
	}
	return web.Stream(func(w io.Writer) error { _, err := w.Write(image.Data); return err }).
		WithHeader("Content-Type", image.Mime).WithHeader("X-Content-Type-Options", "nosniff").
		WithHeader("Content-Disposition", "inline").WithHeader("Referrer-Policy", "no-referrer").
		WithHeader("Cross-Origin-Resource-Policy", "same-origin")
}
