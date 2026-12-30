package boards

import (
	"encoding/json"
	"errors"
	"slices"
	"strings"
)

var colors = strings.Fields("blush peach butter pear mint ice lavender mist pink coral honey lime aqua sky lilac silver rose orange amber grass teal blue violet gray red rust gold green ocean cobalt purple slate berry brick bronze olive pine navy plum charcoal")
var icons = strings.Fields("none inbox list backlog calendar clock flag play progress empty quarter half threequarter full pause warning lock eye check star heart bookmark tag pin target bolt spark lightbulb bug code rocket chat people edit image globe send home folder box archive coffee trophy")

// Explicit null appends the item. An omitted beforeId is invalid.
type moveTarget struct {
	present bool
	id      string
}

func (target *moveTarget) UnmarshalJSON(data []byte) error {
	var id *string
	if err := json.Unmarshal(data, &id); err != nil {
		return err
	}
	*target = moveTarget{present: true}
	if id != nil {
		if !validID(*id) {
			return errors.New("invalid destination ID")
		}
		target.id = strings.ToLower(*id)
	}
	return nil
}

func (c command) valid() bool {
	if c.Type == "list.move" || c.Type == "card.move" {
		return validID(c.ID) && c.BeforeID.present && c.Title == "" && c.Color == "" && c.Icon == "" &&
			((c.Type == "list.move" && c.ListID == "") || (c.Type == "card.move" && validID(c.ListID)))
	}
	if c.ID != "" || c.BeforeID.present {
		return false
	}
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
