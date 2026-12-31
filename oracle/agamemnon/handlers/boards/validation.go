package boards

import (
	"encoding/json/jsontext"
	"encoding/json/v2"
	"slices"
	"strings"
)

var patterns = strings.Fields("dots grid rules cross none")
var tones = strings.Fields("paper sand blush mist sky lilac")
var colors = strings.Fields("blush peach butter pear mint ice lavender mist pink coral honey lime aqua sky lilac silver rose orange amber grass teal blue violet gray red rust gold green ocean cobalt purple slate berry brick bronze olive pine navy plum charcoal")
var icons = strings.Fields("none inbox list backlog calendar clock flag play progress empty quarter half threequarter full pause warning lock eye check star heart bookmark tag pin target bolt spark lightbulb bug code rocket chat people edit image globe send home folder box archive coffee trophy")

// Parsing consumes the keys allowed for each command. Leftover keys,
// including null or empty fields belonging to another command, are errors.
type object map[string]jsontext.Value

func (o object) read(key string, dst any) bool {
	data, ok := o[key]
	if !ok || data.Kind() == 'n' {
		return false
	}
	delete(o, key)
	return json.Unmarshal(data, dst, json.RejectUnknownMembers(true)) == nil
}

func (o object) optional(key string, dst any) bool {
	_, present := o[key]
	return !present || o.read(key, dst)
}

func (o object) id(key string, dst *string) bool {
	if !o.read(key, dst) || !validID(*dst) {
		return false
	}
	*dst = strings.ToLower(*dst)
	return true
}

func (o object) title(dst *string, max int) bool {
	if !o.read("title", dst) {
		return false
	}
	*dst = strings.TrimSpace(*dst)
	return validTitle(*dst, max)
}

func (o object) before(dst *string) bool {
	if raw, ok := o["beforeId"]; ok && raw.Kind() == 'n' {
		delete(o, "beforeId")
		return true
	}
	return o.id("beforeId", dst)
}

func (cmd *command) parse(o object) bool {
	if !o.read("type", &cmd.Type) {
		return false
	}
	switch cmd.Type {
	case "board.publish":
		return o.read("enabled", &cmd.Enabled) && len(o) == 0
	case "board.delete", "board.cover", "board.cover.remove":
		return len(o) == 0
	case "cards.undo-archive", "cards.restore-all":
		return o.read("revision", &cmd.Revision) && cmd.Revision > 0 && len(o) == 0
	case "card.archive", "card.restore":
		return o.id("id", &cmd.ID) && o.read("version", &cmd.Version) && cmd.Version > 0 && len(o) == 0
	case "list.delete", "card.delete", "list.archive-completed":
		if !o.id("id", &cmd.ID) {
			return false
		}
	case "board.assign":
		_, ok := o["assigneeId"]
		if !ok || !o.nullable("assigneeId", &cmd.AssigneeID, validRef) {
			return false
		}
	case "board.design":
		if len(o) == 0 {
			return false
		}
		if _, ok := o["pattern"]; ok && (!o.read("pattern", &cmd.Pattern) || !slices.Contains(patterns, cmd.Pattern)) {
			return false
		}
		if _, ok := o["tone"]; ok && (!o.read("tone", &cmd.Tone) || !slices.Contains(tones, cmd.Tone)) {
			return false
		}
		_, cmd.HasCover = o["cover"]
		if !o.nullable("cover", &cmd.Cover, validCover) {
			return false
		}
	case "board.rename":
		if !o.title(&cmd.Title, 100) {
			return false
		}
	case "list.create":
		cmd.Icon = "none"
		if !o.title(&cmd.Title, 100) || !o.read("color", &cmd.Color) || !slices.Contains(colors, cmd.Color) ||
			!o.optional("icon", &cmd.Icon) || !slices.Contains(icons, cmd.Icon) {
			return false
		}
	case "list.update":
		if !o.id("id", &cmd.ID) || len(o) == 0 {
			return false
		}
		if _, ok := o["title"]; ok && !o.title(&cmd.Title, 100) {
			return false
		}
		if _, ok := o["color"]; ok && (!o.read("color", &cmd.Color) || !slices.Contains(colors, cmd.Color)) {
			return false
		}
		if _, ok := o["icon"]; ok && (!o.read("icon", &cmd.Icon) || !slices.Contains(icons, cmd.Icon)) {
			return false
		}
	case "comment.create":
		if !o.id("cardId", &cmd.CardID) || !o.read("body", &cmd.Body) {
			return false
		}
		if _, ok := o["parentId"]; ok && !o.id("parentId", &cmd.ParentID) {
			return false
		}
	case "comment.delete", "comment.react":
		if !o.id("cardId", &cmd.CardID) || !o.id("id", &cmd.ID) {
			return false
		}
		if cmd.Type == "comment.react" && (!o.read("emoji", &cmd.Emoji) || !slices.Contains(reactions, cmd.Emoji) || !o.read("on", &cmd.On)) {
			return false
		}
	case "card.create":
		if !o.id("listId", &cmd.ListID) || !o.title(&cmd.Title, 240) {
			return false
		}
		cmd.Fields = o
		return true
	case "card.update":
		if !o.id("id", &cmd.ID) || !o.read("version", &cmd.Version) || cmd.Version < 1 || !o.read("fields", &cmd.Fields) || len(cmd.Fields) == 0 {
			return false
		}
	case "list.move", "card.move":
		if !o.id("id", &cmd.ID) || !o.before(&cmd.BeforeID) {
			return false
		}
		if cmd.Type == "card.move" && !o.id("listId", &cmd.ListID) {
			return false
		}
	default:
		return false
	}
	return len(o) == 0
}
