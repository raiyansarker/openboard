package boards

import (
	"encoding/json"

	"go.laravel.com/db"
)

type Label struct {
	Name  string `json:"name"`
	Color string `json:"color"`
}

type CheckItem struct {
	ID   string `json:"id"`
	Text string `json:"text"`
	Done bool   `json:"done"`
}

type Card struct {
	ID               string               `json:"id"`
	BoardID          string               `json:"boardId"`
	ListID           string               `json:"listId"`
	Position         string               `json:"position"`
	Version          int64                `json:"version"`
	Title            string               `json:"title"`
	Description      string               `json:"description"`
	DescriptionDoc   *json.RawMessage     `json:"descriptionDoc"`
	CommentCount     int                  `json:"commentCount"`
	CommentsRevision int64                `json:"commentsRevision"`
	Labels           db.JSON[[]Label]     `json:"labels"`
	Cover            *string              `json:"cover"`
	PhotoCover       *string              `json:"photoCover"`
	DueDate          *string              `json:"dueDate"`
	AssigneeID       *string              `json:"assigneeId"`
	Completed        bool                 `json:"completed"`
	Checklist        db.JSON[[]CheckItem] `json:"checklist"`
}
