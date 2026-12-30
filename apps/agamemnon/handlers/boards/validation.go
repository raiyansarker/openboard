package boards

import (
	"fmt"
	"slices"
	"strings"
)

var colors = strings.Fields("blush peach butter pear mint ice lavender mist pink coral honey lime aqua sky lilac silver rose orange amber grass teal blue violet gray red rust gold green ocean cobalt purple slate berry brick bronze olive pine navy plum charcoal")
var icons = strings.Fields("none inbox list backlog calendar clock flag play progress empty quarter half threequarter full pause warning lock eye check star heart bookmark tag pin target bolt spark lightbulb bug code rocket chat people edit image globe send home folder box archive coffee trophy")

func (c command) valid() bool {
	switch c.Type {
	case "board.rename":
		return validTitle(c.Title, 100) && c.ListID == "" && c.Color == "" && c.Icon == ""
	case "list.create":
		return validTitle(c.Title, 100) && c.ListID == "" && slices.Contains(colors, c.Color) && (c.Icon == "" || slices.Contains(icons, c.Icon))
	case "card.create":
		return validTitle(c.Title, 240) && validID(c.ListID) && c.Color == "" && c.Icon == ""
	}
	return false
}

// Append-only positions sort after the template's a0…a3 keys.
// The prefix t denotes a 20-digit integer in fractional-indexing.
func position(revision int64) string { return fmt.Sprintf("t%020d", revision) }
