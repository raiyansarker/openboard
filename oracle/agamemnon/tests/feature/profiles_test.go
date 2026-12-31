package feature_test

import (
	"bytes"
	"encoding/base64"
	"image"
	"image/png"
	"strings"
	"testing"

	"app/tests"
	"go.laravel.com/laraveltest"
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

// saved is what the API now keeps instead of the picture: an address on the
// disk, under the owner's own folder. A row that still holds base64 would fail
// here, which is the point of storing it.
type saved struct {
	ID    string  `json:"id"`
	Name  string  `json:"name"`
	Email string  `json:"email"`
	Image *string `json:"image"`
}

func avatarLink(t *testing.T, client *laraveltest.Client, owner string) string {
	t.Helper()
	row := client.GetJSON("/api/session").AssertOK().JSON[saved]()
	if row.Image == nil {
		t.Fatal("expected the account to have a picture")
	}
	// The base depends on the disk a deployment configured, so only the part the
	// API controls is asserted: an http address, in the owner's folder, with the
	// picture's own extension.
	want := "/avatars/" + strings.ToLower(owner) + "/"
	if !strings.HasPrefix(*row.Image, "http") || !strings.Contains(*row.Image, want) ||
		!strings.HasSuffix(strings.SplitN(*row.Image, "?", 2)[0], ".png") {
		t.Fatalf("picture %q is not an address on the disk under %s", *row.Image, want)
	}
	return *row.Image
}

func TestProfileEditsCannotOverwriteOAuthOrChangeAnotherAccount(t *testing.T) {
	c := tests.New(t)
	c.PatchJSON("/api/session", payload{"name": "Atlas"}).AssertUnauthorized()
	me := signIn(t, c, "Athena")
	other := c.NewBrowser()
	stranger := signIn(t, other, "Hermes")
	photo := avatarURL(t, 192)
	path := "/api/session"
	c.PatchJSON(path, payload{"name": "  Pallas ", "image": photo, "email": stranger.Email, "id": stranger.ID}).AssertNoContent()
	link := avatarLink(t, c, me.ID)
	edited := c.GetJSON(path).AssertOK().JSON[saved]()
	if edited.ID != me.ID || edited.Email != me.Email || edited.Name != "Pallas" {
		t.Fatalf("the edit reached another field: %+v", edited)
	}
	// The address is what a browser loads, so replacing the picture must mint a
	// new one: a cache holding the old address would otherwise keep showing the
	// picture that was replaced.
	c.PatchJSON(path, payload{"name": "Owl", "image": avatarURL(t, 96)}).AssertNoContent()
	if again := avatarLink(t, c, me.ID); again == link {
		t.Fatal("a replaced picture kept its old address")
	}
	other.GetJSON(path).AssertOK().AssertJSON(payload{"id": stranger.ID, "email": stranger.Email, "name": "Hermes", "image": nil})
	for _, bad := range []string{"https://example.org/photo", "data:image/svg+xml;base64,PHN2Zz4=", strings.Replace(photo, "png", "webp", 1), avatarURL(t, 193), "data:image/png;base64," + strings.Repeat("A", 65536)} {
		c.PatchJSON(path, payload{"name": "Invalid", "image": bad}).AssertStatus(400)
	}
	c.PatchJSON(path, payload{"name": " "}).AssertStatus(400)
	c.PatchJSON(path, payload{"name": strings.Repeat("😀", 41)}).AssertStatus(400)
	c.GetJSON(path).AssertOK().AssertJSON(payload{"name": "Owl"})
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
	// A logo arrives as a picture and is kept as an address on the disk, in the
	// organization's own folder.
	c.PostJSON(base, payload{"name": "First", "slug": "first", "logo": avatarURL(t, 10)}).AssertNoContent()
	team := activeTeam(t, c)
	if team.Logo == nil || !strings.HasPrefix(*team.Logo, "http") ||
		!strings.Contains(*team.Logo, "/avatars/"+team.ID+"/") {
		t.Fatalf("logo %v is not an address on the disk", team.Logo)
	}
	logo := *team.Logo
	member, _ := join(t, c, team, "Hera", "member")
	createBoard(t, c, "blank")
	createBoard(t, c, "kanban")
	c.GetJSON(base).AssertOK().AssertJSON([]payload{{"id": team.ID, "name": "First", "slug": "first", "logo": logo, "members": 2, "boards": 2}})
	c.PostJSON(base, payload{"name": "Duplicate", "slug": "first"}).AssertStatus(409).AssertJSON(payload{"code": "ORGANIZATION_ALREADY_EXISTS"})
	c.AssertDatabaseCount("organizations", 1)
	member.PatchJSON(base+"/"+team.ID, payload{"name": "Renamed", "slug": "other", "logo": nil}).AssertForbidden()
	c.PatchJSON(base+"/"+team.ID, payload{"name": "First board"}).AssertNoContent()
	if current := activeTeam(t, c); current.Logo == nil || *current.Logo != logo || current.Slug != "first" {
		t.Fatal("name edit cleared organization settings")
	}
	c.PostJSON(base, payload{"name": "Second", "slug": "second"}).AssertNoContent()
	c.PatchJSON(base+"/"+team.ID, payload{"name": "No", "slug": "second"}).AssertStatus(409)
	c.PatchJSON(base+"/"+team.ID, payload{"name": "North Star", "slug": "north-star", "logo": nil}).AssertNoContent()
	member.GetJSON(base).AssertOK().AssertJSON([]payload{{"name": "North Star", "slug": "north-star", "logo": nil}})
}
