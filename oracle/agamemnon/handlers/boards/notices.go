package boards

import (
	"context"
	"slices"

	"app/jobs"
	"app/models"
	"app/notices"
	"app/services"
	"go.laravel.com/date"
	"go.laravel.com/db"
	"go.laravel.com/queue"
	"go.laravel.com/str"
	"time"
)

// Notification rows share the board transaction. The inbox is polled, so a
// write only has to commit its rows; nothing is pushed to another reader.
//
// Email and digest rows join the same transaction. A job queued here can only
// run after the commit, so a rolled-back board change never mails anyone, and a
// committed one never loses its notification.
type inboxes struct{}

type activity struct {
	board, actor, name string
	kind               notices.Kind
	card, comment      *string
	recipients         []string
}

// recipient is one person's notification settings on the board the event
// happened on. The planner reads them per event, so no client-supplied address
// or preference enters the queue.
type subscriber struct {
	ID               string  `json:"id"`
	Email            string  `json:"email"`
	Verified         bool    `json:"verified"`
	AssignmentsInApp bool    `json:"assignmentsInApp"`
	AssignmentEmail  bool    `json:"assignmentEmail"`
	MentionEmail     bool    `json:"mentionEmail"`
	MuteAssignments  bool    `json:"muteAssignments"`
	MuteEmails       bool    `json:"muteEmails"`
	DigestZone       *string `json:"digestZone"`
}

// wants reports the channels this person receives kind on. An assignment
// follows the assignment switches; a mention is always in the inbox and
// follows only the mention switch, as the settings screen describes.
func (person subscriber) wants(kind notices.Kind) (inApp, email bool) {
	if kind.Assignment() {
		return person.AssignmentsInApp && !person.MuteAssignments, person.AssignmentEmail && !person.MuteEmails
	}

	return true, person.MentionEmail && !person.MuteEmails
}

func (targets inboxes) record(ctx context.Context, a activity) error {
	if len(a.recipients) == 0 || a.actor == "" {
		return nil
	}
	people, err := db.Select[subscriber](ctx, `SELECT m.id,u.email,u.email_verified_at IS NOT NULL AS verified,
        coalesce(p.assignments_in_app,1) AS assignments_in_app,
        coalesce(p.assignment_email,0) AS assignment_email,
        coalesce(p.mention_email,0) AS mention_email,
        p.digest_zone,
        coalesce(s.mute_assignments,0) AS mute_assignments,
        coalesce(s.mute_emails,0) AS mute_emails
    FROM memberships m
    JOIN boards b ON b.organization_id=m.organization_id
    JOIN users u ON u.id=m.user_id
    LEFT JOIN notification_preferences p ON p.user_id=m.user_id
    LEFT JOIN board_notification_settings s ON s.board_id=b.id AND s.member_id=m.id
    WHERE b.id=? AND m.id<>? AND m.id IN (SELECT value FROM json_each(?))
    ORDER BY m.id`, a.board, a.actor, db.JSON[[]string]{V: a.recipients})
	if err != nil {
		return err
	}
	now := date.Now(ctx)
	var place venue
	var read bool
	for _, person := range people {
		inApp, email := person.wants(a.kind)
		// One identifier names the event for this person, so the inbox row
		// and the email that repeats it are the same notification.
		id := str.ULID()
		if inApp {
			if _, err := db.Exec(ctx, `INSERT INTO notifications(id,recipient_id,board_id,card_id,comment_id,actor_name,kind,created_at)
    VALUES(?,?,?,?,?,?,?,?)`, id, person.ID, a.board, a.card, a.comment, a.name, string(a.kind), now.UnixMilli()); err != nil {
				return err
			}
		}
		if !email || !person.Verified || person.Email == "" {
			continue
		}
		// The names only matter to an email, so a board where nobody wants
		// one never pays for the lookup.
		if !read {
			if place, err = venueOf(ctx, a); err != nil {
				return err
			}
			read = true
		}
		if err := enqueue(ctx, a, person, id, place, now); err != nil {
			return err
		}
	}

	return nil
}

// venue is the board and card name an email displays, read at most once per
// event and only when someone wants email.
type venue struct {
	board string
	card  *string
}

func venueOf(ctx context.Context, a activity) (venue, error) {
	board, err := db.SelectOne[string](ctx, "SELECT title FROM boards WHERE id=?", a.board)
	if err != nil {
		return venue{}, err
	}
	at := venue{board: board}
	if a.card == nil {
		return at, nil
	}
	card, err := db.SelectOne[string](ctx, "SELECT title FROM cards WHERE id=?", *a.card)
	if err != nil && !db.IsNotFound(err) {
		return venue{}, err
	}
	if err == nil {
		at.card = &card
	}

	return at, nil
}

// mail queues this person's activity, either as an email now or as a row for
// their daily digest. Only a channel that has a design is used: an email switch
// can be on while email is off, and a queued job that can only fail would spend
// its retries and leave a failure behind for an inbox row the person already
// has. A digest subscriber whose digest has no design gets the email now rather
// than a row that waits for a date that never comes.
func enqueue(ctx context.Context, a activity, person subscriber, id string, place venue, now time.Time) error {
	settings := services.From(ctx)
	if settings == nil {
		return nil
	}
	if person.DigestZone != nil && settings.Mail.DigestAvailable() {
		at, ok := notices.NextDigest(now, *person.DigestZone)
		if ok {
			_, err := db.Exec(ctx, `INSERT INTO activity_mail(id,recipient_id,actor_name,kind,board_id,card_id,comment_id,created_at,digest_at)
    VALUES(?,?,?,?,?,?,?,?,?)`, str.ULID(), person.ID, a.name, string(a.kind), a.board, a.card, a.comment, now.UnixMilli(), at.UnixMilli())

			return err
		}
		// The settings screen refuses an unknown zone, so a row that names
		// one was written before the zone changed meaning. Send it now
		// rather than hold it until a digest date that will never come.
	}
	if !settings.Mail.Available() {
		return nil
	}

	return notify(ctx, a, person, id, place)
}

func notify(ctx context.Context, a activity, person subscriber, id string, place venue) error {
	_, err := queue.Dispatch(ctx, jobs.ActivityMail{
		NoticeID:  id,
		Email:     person.Email,
		ActorName: a.name,
		Kind:      string(a.kind),
		BoardID:   a.board,
		BoardName: place.board,
		Title:     title(place),
		CardID:    a.card,
	})

	return err
}

// title is what the email names in its heading: the card when the event
// happened on one, otherwise the board.
func title(place venue) string {
	if place.card != nil {
		return *place.card
	}

	return place.board
}

func (targets inboxes) assigned(ctx context.Context, board Board, card *string, prior, next *string) error {
	if next == nil || (prior != nil && *prior == *next) {
		return nil
	}
	kind := notices.Board
	if card != nil {
		kind = notices.Card
	}
	return targets.record(ctx, activity{board: board.ID, actor: board.MemberID, name: displayName(models.CurrentUser(ctx)), kind: kind, card: card, recipients: []string{*next}})
}

func (targets inboxes) cardSaved(ctx context.Context, board Board, previous, card Card) error {
	if added := addedAssignees(previous, card); len(added) > 0 {
		if err := targets.record(ctx, activity{board: board.ID, actor: board.MemberID, name: displayName(models.CurrentUser(ctx)), kind: notices.Card, card: &card.ID, recipients: added}); err != nil {
			return err
		}
	}
	if card.DescriptionDoc == nil || previous.DescriptionDoc == card.DescriptionDoc {
		return nil
	}
	var known []string
	if previous.DescriptionDoc != nil {
		known = previous.DescriptionDoc.V.mentions()
	}
	recipients := slices.DeleteFunc(card.DescriptionDoc.V.mentions(), func(id string) bool { return slices.Contains(known, id) })
	return targets.record(ctx, activity{board: board.ID, actor: board.MemberID, name: displayName(models.CurrentUser(ctx)), kind: notices.Description, card: &card.ID, recipients: recipients})
}
