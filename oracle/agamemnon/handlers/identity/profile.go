package identity

import (
	"strings"
	"unicode/utf16"

	"app/media"
	"app/models"
	"app/services"

	"go.laravel.com/db"
	"go.laravel.com/web"
)

func Update(r *web.Request) *web.Response {
	type profile struct {
		Name  string       `json:"name"`
		Image media.Avatar `json:"image"`
	}
	data, err := r.JSON[profile]()
	if err != nil {
		return web.Fail(err)
	}
	name := strings.TrimSpace(data.Name)
	if name == "" || len(utf16.Encode([]rune(name))) > 80 || strings.ContainsRune(name, 0) {
		return web.JSON(map[string]string{"error": "Enter a display name of 1 to 80 characters."}).WithStatus(400)
	}
	// The picture goes to the disk; the row keeps only where it is served from,
	// so every response that names this person stays small.
	link, err := media.Save(r, models.CurrentUser(r).ID, data.Image)
	if err != nil {
		return web.Fail(err)
	}
	_, err = db.Exec(r, `UPDATE users SET name=?,image=CASE WHEN ? THEN ? ELSE image END,image_override=CASE WHEN ? THEN TRUE ELSE image_override END,updated_at=CURRENT_TIMESTAMP WHERE id=?`,
		name, data.Image.Set, link, data.Image.Set, models.CurrentUser(r).ID)
	if err != nil {
		return web.Fail(err)
	}
	services.From(r).Live.Reauthorize()
	return web.NoContent()
}
