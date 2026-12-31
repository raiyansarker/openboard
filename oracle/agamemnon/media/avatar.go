package media

import (
	"context"
	"strings"

	"go.laravel.com/storage"
	"go.laravel.com/str"
)

// Save writes the picture an avatar arrived with and answers the address to
// keep in its place.
//
// Every write mints a new key: a replacement is then a new address, so a browser
// or a CDN cannot keep showing the picture that was replaced. A nil answer means
// the row keeps no picture — either the caller asked to clear it, or no picture
// came with the request.
func Save(ctx context.Context, owner string, avatar Avatar) (*string, error) {
	if !avatar.Set || len(avatar.Image) == 0 {
		return nil, nil
	}
	key := "avatars/" + strings.ToLower(owner) + "/" + str.ULID() + extension(avatar.Mime)
	if err := storage.From(ctx).Put(ctx, key, avatar.Image); err != nil {
		return nil, err
	}
	link, err := Link(ctx, key)
	if err != nil {
		return nil, err
	}
	return &link, nil
}

// extension keeps the stored file readable as the format it is, which matters
// when a disk serves it without asking this process for a content type.
func extension(mime string) string {
	switch mime {
	case "image/jpeg":
		return ".jpg"
	case "image/webp":
		return ".webp"
	}
	return ".png"
}
