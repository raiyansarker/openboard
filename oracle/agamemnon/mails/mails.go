// Package mails holds Open Board's transactional email types.
//
// Each type describes the values a Loops design displays. The designs live in
// the repository under emails/ and are published to Loops, so a mailable here
// carries variables rather than markup: renaming a field renames a
// {data.*} placeholder the template reads.
package mails

import (
	"net/url"
	"strings"
	"time"

	"app/mail/loops"
	"go.laravel.com/mail"
)

// display prepares a user-controlled name for a template. It collapses
// whitespace so the name stays one line, trims and bounds the length, and
// breaks up domains with a zero-width space so a display name like
// "Evil.Example.com" never becomes an auto-linked domain in an inbox.
func display(value, fallback string) string {
	cleaned := []rune(strings.Join(strings.Fields(value), " "))
	if len(cleaned) > 100 {
		cleaned = cleaned[:100]
	}
	if name := strings.TrimSpace(strings.ReplaceAll(string(cleaned), ".", ".\u200b")); name != "" {
		return name
	}

	return fallback
}

// expires renders an expiry in UTC, the way the invitation templates display
// it. A single timezone keeps the promise in the email unambiguous even when
// the invitation is accepted from another zone.
func expires(at time.Time) string {
	return at.UTC().Format("Jan 2, 2006, 3:04 PM") + " UTC"
}

// origin renders the deployment origin the way the templates use it in footer
// links, without a trailing slash.
func origin(appURL string) string {
	return strings.TrimRight(appURL, "/")
}

// link joins the deployment origin and path, escaping the identifier so an
// invitation key cannot alter the URL's shape.
func link(origin, path, id string) string {
	return strings.TrimRight(origin, "/") + path + url.PathEscape(id)
}

// template wraps variables in the Loops option every mailable here sends
// through.
func template(id string, variables map[string]any) []mail.TransportOption {
	return []mail.TransportOption{loops.Template{ID: id, Variables: variables}}
}
