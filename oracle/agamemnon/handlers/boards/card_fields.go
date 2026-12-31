package boards

import (
	"slices"
	"strings"
	"time"

	"go.laravel.com/web"
)

var labelColors = strings.Fields("gray blue sky teal green lime amber orange red rose pink violet")
var covers = strings.Fields("fold bloom orbit tide summit weave")

func (o object) nullable(key string, dest **string, valid func(string) bool) bool {
	raw, ok := o[key]
	if !ok {
		return true
	}
	if raw.Kind() == 'n' {
		delete(o, key)
		*dest = nil
		return true
	}
	var value string
	if !o.read(key, &value) || !valid(value) {
		return false
	}
	*dest = &value
	return true
}

func validDate(value string) bool {
	_, err := time.Parse(time.DateOnly, value)
	return err == nil
}
func validCover(value string) bool { return slices.Contains(covers, value) }

func (o object) labels(card *Card) bool {
	if _, ok := o["labels"]; !ok {
		return true
	}
	var labels []Label
	if !o.read("labels", &labels) || len(labels) > 6 {
		return false
	}
	names := map[string]bool{}
	for i := range labels {
		label := &labels[i]
		label.Name = strings.TrimSpace(label.Name)
		key := strings.ToLower(label.Name)
		if names[key] || !validTitle(label.Name, 32) || !slices.Contains(labelColors, label.Color) {
			return false
		}
		names[key] = true
	}
	card.Labels.V = labels
	return true
}

func (o object) checklist(card *Card) bool {
	if _, ok := o["checklist"]; !ok {
		return true
	}
	var rows []object
	if !o.read("checklist", &rows) || len(rows) > 50 {
		return false
	}
	items := make([]CheckItem, len(rows))
	ids := map[string]bool{}
	for i, row := range rows {
		item := &items[i]
		if !row.id("id", &item.ID) || ids[item.ID] || !row.read("text", &item.Text) ||
			!row.read("done", &item.Done) || len(row) != 0 {
			return false
		}
		item.Text = strings.TrimSpace(item.Text)
		if !validTitle(item.Text, 240) {
			return false
		}
		ids[item.ID] = true
	}
	card.Checklist.V = items
	return true
}

// Only explicit null clears an optional card value. A missing key preserves
// the field already read in this transaction.
func (o object) applyTo(card *Card, creating bool) error {
	if !o.labels(card) {
		return web.Errorf(400, "Choose up to six labels with unique names and valid colors.")
	}
	if !o.nullable("dueDate", &card.DueDate, validDate) {
		return web.Errorf(400, "Choose a valid due date.")
	}
	if !o.nullable("cover", &card.Cover, validCover) {
		return web.Errorf(400, "Choose a valid card cover.")
	}
	if !o.nullable("photoCover", &card.PhotoCover, validID) {
		return web.Errorf(400, "Choose a valid cover photo.")
	}
	if err := o.assignees(card); err != nil {
		return err
	}
	if !creating {
		if _, ok := o["title"]; ok && !o.title(&card.Title, 240) {
			return web.Errorf(400, "Enter a card title of up to 240 characters.")
		}
		if !o.optional("completed", &card.Completed) {
			return web.Errorf(400, "Invalid completion status.")
		}
		if !o.checklist(card) {
			return web.Errorf(400, "Supply up to 50 checklist items with distinct IDs, text and completion status.")
		}
	}
	if len(o) != 0 {
		return web.Errorf(400, "Unknown card field.")
	}
	return nil
}

// Keep the first member in assignee_id for older readers and availability checks.
func (o object) assignees(card *Card) error {
	_, single := o["assigneeId"]
	_, multiple := o["assigneeIds"]
	ids := []string{}
	switch {
	case multiple:
		if single || !o.read("assigneeIds", &ids) || ids == nil {
			return web.Errorf(400, "Supply an array of assignees.")
		}
	case single:
		var id *string
		if !o.nullable("assigneeId", &id, validRef) {
			return web.Errorf(400, "Choose a valid assignee.")
		}
		if len(card.AssigneeIDs.V) > 1 {
			if id != nil && strings.EqualFold(*id, card.AssigneeIDs.V[0]) {
				return nil
			}
			return web.Errorf(409, "Use assigneeIds to edit a card with multiple assignees.")
		}
		if id != nil {
			ids = append(ids, *id)
		}
	default:
		if card.AssigneeIDs.V != nil {
			return nil
		}
	}
	seen := map[string]bool{}
	for i, id := range ids {
		id = strings.ToLower(id)
		if !validRef(id) || seen[id] {
			return web.Errorf(400, "Choose distinct, valid assignees.")
		}
		seen[id] = true
		ids[i] = id
	}
	card.AssigneeIDs.V = ids
	card.AssigneeID = nil
	if len(ids) > 0 {
		card.AssigneeID = &ids[0]
	}
	return nil
}
