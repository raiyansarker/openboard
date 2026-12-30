// Package media accepts only the raster formats used by the board editor.
package media

import (
	"bytes"
	"encoding/base64"
	"encoding/json"
	"errors"
	"image"
	_ "image/jpeg"
	_ "image/png"
	"strings"

	_ "golang.org/x/image/webp"
)

// Check dimensions before decoding to limit decompression costs on a small host.
func ImageType(data []byte, maxPixels int) string {
	cfg, format, err := image.DecodeConfig(bytes.NewReader(data))
	if err != nil || cfg.Width <= 0 || cfg.Height <= 0 || cfg.Width > maxPixels/cfg.Height {
		return ""
	}
	switch format {
	case "jpeg", "png", "webp":
	default:
		return ""
	}
	if _, actual, err := image.Decode(bytes.NewReader(data)); err != nil || actual != format {
		return ""
	}
	return "image/" + format
}

// A missing photo keeps the existing value. An explicit null removes it.
type Avatar struct {
	Set bool
	URL *string
}

func (a *Avatar) UnmarshalJSON(data []byte) error {
	a.Set = true
	if err := json.Unmarshal(data, &a.URL); err != nil || a.URL == nil {
		return err
	}
	value := *a.URL
	head, payload, ok := strings.Cut(value, ";base64,")
	if !ok || len(value) > 65536 || !strings.HasPrefix(head, "data:image/") {
		return errors.New("invalid avatar")
	}
	raw, err := base64.StdEncoding.Strict().DecodeString(payload)
	if err != nil || head != "data:"+ImageType(raw, 192*192) {
		return errors.New("invalid avatar image")
	}
	return nil
}
