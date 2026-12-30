package mails

import (
	"context"
	"net/url"
	"strings"

	"app/notices"
	"go.laravel.com/mail"
)

// Activity tells someone about one event they opted into: an assignment or a
// mention. The Loops design is emails/activity.lmx.
type Activity struct {
	To         string
	AppURL     string
	TemplateID string

	// ActorName is who caused the event.
	ActorName string
	// Kind decides the sentence and the link's query.
	Kind notices.Kind
	// BoardID is the board the event happened on.
	BoardID string
	// BoardName and Title are the board and the card the design displays.
	BoardName string
	Title     string
	// CardID is the card the event happened on, when there is one.
	CardID *string
}

// Build returns the message for this activity.
func (m Activity) Build(context.Context) mail.Message {
	return mail.Message{
		// Loops renders the subject from the design; this one labels the
		// application log of a dry run.
		Subject: display(m.ActorName, "A teammate") + " " + m.Kind.Action(),
		Options: template(m.TemplateID, m.variables()),
	}
}

// variables are the values emails/activity.lmx reads. The digest reuses them so
// one notification looks the same whether it is sent now or at 09:00.
func (m Activity) variables() map[string]any {
	return map[string]any{
		"appUrl":      origin(m.AppURL),
		"activityUrl": m.link(),
		"actorName":   display(m.ActorName, "A teammate"),
		"action":      m.Kind.Action(),
		"title":       display(m.Title, "OpenBoard"),
		"boardName":   display(m.BoardName, "Your board"),
	}
}

func (m Activity) link() string {
	target := origin(m.AppURL) + "/b/" + url.PathEscape(m.BoardID)
	if query := m.Kind.Search(m.CardID); len(query) > 0 {
		return target + "?" + query.Encode()
	}

	return target
}

// ActivityDigest bundles several activities into the daily summary for someone
// who chose a digest timezone. The Loops design is emails/activity-digest.lmx.
type ActivityDigest struct {
	To         string
	AppURL     string
	TemplateID string

	// Items are the activities, oldest first.
	Items []Activity
}

// Build returns the message for this digest.
func (m ActivityDigest) Build(context.Context) mail.Message {
	items := make([]map[string]any, 0, len(m.Items))
	for _, item := range m.Items {
		items = append(items, item.variables())
	}
	subject := "Your OpenBoard digest"
	boards := make([]string, 0, len(m.Items))
	for _, item := range m.Items {
		if name := display(item.BoardName, ""); name != "" && !contains(boards, name) {
			boards = append(boards, name)
		}
	}
	if len(boards) > 0 {
		subject = "Your OpenBoard digest for " + strings.Join(boards, ", ")
	}

	return mail.Message{
		Subject: subject,
		Options: template(m.TemplateID, map[string]any{
			"appUrl": origin(m.AppURL),
			"items":  items,
		}),
	}
}

func contains(list []string, value string) bool {
	for _, item := range list {
		if item == value {
			return true
		}
	}

	return false
}
