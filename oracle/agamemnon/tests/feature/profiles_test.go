package feature_test

import (
	"bytes"
	"encoding/base64"
	"image"
	"image/png"
	"strings"
	"testing"

	"app/tests"
)

func pngImage(t *testing.T, side int) []byte {
	t.Helper()
	var b bytes.Buffer
	if err := png.Encode(&b, image.NewRGBA(image.Rect(0, 0, side, side))); err != nil {
		t.Fatal(err)
	}
	return b.Bytes()
}
func avatarURL(t *testing.T, side int) string {
	t.Helper()
	return "data:image/png;base64," + base64.StdEncoding.EncodeToString(pngImage(t, side))
}

func TestProfileEditsCannotOverwriteOAuthOrChangeAnotherAccount(t *testing.T) {
	c := tests.New(t)
	c.PatchJSON("/api/session", payload{"name": "Atlas"}).AssertUnauthorized()
	account := signIn(t, c, "Athena")
	other := c.NewBrowser()
	stranger := signIn(t, other, "Hermes")
	photo := avatarURL(t, 192)
	path := "/api/session"
	c.PatchJSON(path, payload{"name": "  Pallas ", "image": photo, "email": stranger.Email, "id": stranger.ID}).AssertNoContent()
	c.GetJSON(path).AssertOK().AssertJSON(payload{"id": account.ID, "email": account.Email, "name": "Pallas", "image": photo})
	other.GetJSON(path).AssertOK().AssertJSON(payload{"id": stranger.ID, "email": stranger.Email, "name": "Hermes", "image": nil})
	c.PatchJSON(path, payload{"name": "Owl"}).AssertNoContent()
	c.GetJSON(path).AssertOK().AssertJSON(payload{"image": photo})
	for _, bad := range []string{"https://example.org/photo", "data:image/svg+xml;base64,PHN2Zz4=", strings.Replace(photo, "png", "webp", 1), avatarURL(t, 193), "data:image/png;base64," + strings.Repeat("A", 65536)} {
		c.PatchJSON(path, payload{"name": "Invalid", "image": bad}).AssertStatus(400)
	}
	c.PatchJSON(path, payload{"name": " "}).AssertStatus(400)
	c.PatchJSON(path, payload{"name": strings.Repeat("😀", 41)}).AssertStatus(400)
	c.GetJSON(path).AssertOK().AssertJSON(payload{"name": "Owl", "image": photo})
	c.PatchJSON(path, payload{"name": "Owl", "image": nil}).AssertNoContent()
	c.GetJSON(path).AssertOK().AssertJSON(payload{"name": "Owl", "image": nil})
}

func TestOrganizationHandlesPhotosCountsAndPermissions(t *testing.T) {
	c := tests.New(t)
	signIn(t, c, "Athena")
	base := "/api/organizations"
	for _, slug := range []string{"-test", "a--b", "Not-A-Slug", "bad slug", strings.Repeat("a", 49)} {
		c.PostJSON(base, payload{"name": "Bad", "slug": slug}).AssertStatus(400)
	}
	photo := avatarURL(t, 10)
	c.PostJSON(base, payload{"name": "First", "slug": "first", "logo": photo}).AssertNoContent()
	team := activeTeam(t, c)
	member, _ := join(t, c, team, "Hera", "member")
	createBoard(t, c, "blank")
	createBoard(t, c, "kanban")
	c.GetJSON(base).AssertOK().AssertJSON([]payload{{"id": team.ID, "name": "First", "slug": "first", "logo": photo, "members": 2, "boards": 2}})
	c.PostJSON(base, payload{"name": "Duplicate", "slug": "first"}).AssertStatus(409).AssertJSON(payload{"code": "ORGANIZATION_ALREADY_EXISTS"})
	c.AssertDatabaseCount("organizations", 1)
	member.PatchJSON(base+"/"+team.ID, payload{"name": "Renamed", "slug": "other", "logo": nil}).AssertForbidden()
	c.PatchJSON(base+"/"+team.ID, payload{"name": "First board"}).AssertNoContent()
	if current := activeTeam(t, c); current.Logo == nil || *current.Logo != photo || current.Slug != "first" {
		t.Fatal("name edit cleared organization settings")
	}
	c.PostJSON(base, payload{"name": "Second", "slug": "second"}).AssertNoContent()
	c.PatchJSON(base+"/"+team.ID, payload{"name": "No", "slug": "second"}).AssertStatus(409)
	c.PatchJSON(base+"/"+team.ID, payload{"name": "North Star", "slug": "north-star", "logo": nil}).AssertNoContent()
	member.GetJSON(base).AssertOK().AssertJSON([]payload{{"name": "North Star", "slug": "north-star", "logo": nil}})
}
