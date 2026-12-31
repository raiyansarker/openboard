// Package activity holds the vocabulary of the notifications Open Board
// records: which events exist, how each one reads in an email, and which board
// view an inbox row or an email links to.
//
// The inbox and the mailer both read this package, so a new kind cannot be
// stored with one wording and mailed with another.
package notices

import (
	"net/url"
	"time"
)

// Kind names an event that produces a notification.
type Kind string

// The kinds stored in notifications.kind and activity_mail.kind.
const (
	// Board means someone gained access to a board.
	Board Kind = "board"
	// Card means someone became the assignee of a card.
	Card Kind = "card"
	// Description means someone was mentioned in a card description.
	Description Kind = "description"
	// Comment means someone was mentioned in a comment.
	Comment Kind = "comment"
	// Reply means someone was mentioned in a reply.
	Reply Kind = "reply"
	// Chat means someone was mentioned in board chat.
	Chat Kind = "chat"
)

// Kinds lists every kind in the order the check constraint accepts them.
var Kinds = []Kind{Board, Card, Description, Comment, Reply, Chat}

// Known reports whether k is a kind the database accepts.
func (k Kind) Known() bool {
	for _, known := range Kinds {
		if k == known {
			return true
		}
	}

	return false
}

// Assignment reports whether k comes from an assignment rather than a
// mention. Assignments follow the assignment switches; mentions follow the
// mention switch.
func (k Kind) Assignment() bool {
	return k == Board || k == Card
}

// action is how each kind reads in an email, after the actor's name.
var action = map[Kind]string{
	Board:       "assigned you to a board",
	Card:        "assigned you to a card",
	Description: "mentioned you in a description",
	Comment:     "mentioned you in a comment",
	Reply:       "mentioned you in a reply",
	Chat:        "mentioned you in board chat",
}

// Action is the phrase an email shows for k, or an empty string for an
// unknown kind so a caller can refuse to send it.
func (k Kind) Action() string {
	return action[k]
}

// Search returns the board query that opens k for the person who received it,
// so an inbox row and an email point at the same view even as the board screen
// changes.
func (k Kind) Search(cardID *string) url.Values {
	query := url.Values{}
	if k == Chat {
		query.Set("chat", "true")

		return query
	}
	if cardID == nil || *cardID == "" {
		return query
	}
	query.Set("card", *cardID)
	if k == Comment || k == Reply {
		query.Set("comments", "true")
	}

	return query
}

// NextDigest returns the next local 09:00 in zone after now, and reports
// whether zone is a timezone the runtime knows.
//
// The schedule is computed on the wall clock rather than by adding 24 hours, so
// a daylight saving transition overnight still delivers at 09:00 local. The
// offset is resolved at the target as well as at now, and the correction runs a
// few times because moving the instant can cross another transition.
func NextDigest(now time.Time, zone string) (time.Time, bool) {
	location, err := time.LoadLocation(zone)
	if err != nil {
		return time.Time{}, false
	}
	// wall reads an instant's local wall clock as if it were UTC, so calendar
	// arithmetic is unaffected by the offset.
	wall := func(at time.Time) time.Time {
		local := at.In(location)

		return time.Date(local.Year(), local.Month(), local.Day(), local.Hour(), local.Minute(), local.Second(), 0, time.UTC)
	}
	day := wall(now)
	if day.Hour() >= 9 {
		day = day.AddDate(0, 0, 1)
	}
	target := time.Date(day.Year(), day.Month(), day.Day(), 9, 0, 0, 0, time.UTC)
	at := target
	for range 3 {
		at = at.Add(target.Sub(wall(at)))
	}

	return at, true
}
