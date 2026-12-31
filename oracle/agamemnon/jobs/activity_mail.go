package jobs

import (
	"context"
	"errors"
	"log/slog"
	"time"

	"app/mailer"
	"app/mails"
	"app/notices"
	"app/services"
	"go.laravel.com/mail"
	"go.laravel.com/queue"
)

// ActivityMail delivers one assignment or mention email. NoticeID is the
// notification row the email describes, and doubles as the provider's
// idempotency key so a retried job cannot send the same activity twice.
type ActivityMail struct {
	NoticeID  string `json:"noticeId"`
	Email     string `json:"email"`
	ActorName string `json:"actorName"`
	// Kind is one of the activity kinds.
	Kind      string  `json:"kind"`
	BoardID   string  `json:"boardId"`
	BoardName string  `json:"boardName"`
	Title     string  `json:"title"`
	CardID    *string `json:"cardId,omitempty"`
}

// JobName names the job in the stored payload and in worker logs.
func (ActivityMail) JobName() string { return "activity.mail" }

// JobOptions retries twice. A provider that was briefly unreachable is worth
// another attempt, and the idempotency key keeps a retry from duplicating a
// send that landed.
func (ActivityMail) JobOptions() queue.Options {
	return queue.Options{Tries: 3, Backoff: []time.Duration{5 * time.Second, time.Minute}}
}

// Handle renders and sends the activity email.
func (j ActivityMail) Handle(ctx context.Context) error {
	settings := services.From(ctx).Mail
	activity, ok := settings.Activity(mails.Activity{
		To:        j.Email,
		ActorName: j.ActorName,
		Kind:      notices.Kind(j.Kind),
		BoardID:   j.BoardID,
		BoardName: j.BoardName,
		Title:     j.Title,
		CardID:    j.CardID,
	})
	if !ok {
		return errors.New("activity mail: this deployment has no Loops design for it")
	}
	// An assignment has a design of its own when the deployment published
	// one, so the email can lead with the card. The activity design covers
	// every other kind, and any deployment without the card design.
	var message mail.Mailable = activity
	design := "activity"
	if notices.Kind(j.Kind) == notices.Card {
		if assignment, ready := settings.CardAssignment(mails.CardAssignment{
			To:        j.Email,
			ActorName: j.ActorName,
			BoardID:   j.BoardID,
			BoardName: j.BoardName,
			CardTitle: j.Title,
			CardID:    j.CardID,
		}); ready {
			message = assignment
			design = "card-assignment"
		}
	}

	delivery := mail.Use(mailer.Name).To(mail.Addr(j.Email))
	email, err := delivery.Render(ctx, message)
	if err != nil {
		return err
	}
	// One activity, one provider idempotency key, however often the job runs.
	email.ID = j.NoticeID

	// The worker logs a failure itself, so only a delivery the provider
	// accepted is logged here. The address stays out of the line.
	started := time.Now()
	err = delivery.SendEmail(ctx, email)
	if err != nil {
		return err
	}
	slog.InfoContext(ctx, "activity email sent",
		"kind", j.Kind, "design", design, "notice", j.NoticeID, "milliseconds", time.Since(started).Milliseconds())

	return nil
}

// ActivityDigest delivers one person's daily summary. The scheduled command
// removes the digest rows before dispatching it, so two overlapping runs cannot
// send the same activity twice; SendingID is what makes a retry of this run
// idempotent at the provider.
type ActivityDigest struct {
	SendingID string                `json:"sendingId"`
	Email     string                `json:"email"`
	Items     []ActivityDigestEntry `json:"items"`
}

// ActivityDigestEntry is one activity inside a digest.
type ActivityDigestEntry struct {
	ActorName string  `json:"actorName"`
	Kind      string  `json:"kind"`
	BoardID   string  `json:"boardId"`
	BoardName string  `json:"boardName"`
	Title     string  `json:"title"`
	CardID    *string `json:"cardId,omitempty"`
}

// JobName names the job in the stored payload and in worker logs.
func (ActivityDigest) JobName() string { return "activity.digest" }

// JobOptions retries twice, as a lost digest is invisible to the person who
// asked for it.
func (ActivityDigest) JobOptions() queue.Options {
	return queue.Options{Tries: 3, Backoff: []time.Duration{5 * time.Second, time.Minute}}
}

// Handle renders and sends the digest.
func (j ActivityDigest) Handle(ctx context.Context) error {
	items := make([]mails.Activity, 0, len(j.Items))
	for _, entry := range j.Items {
		items = append(items, mails.Activity{
			ActorName: entry.ActorName,
			Kind:      notices.Kind(entry.Kind),
			BoardID:   entry.BoardID,
			BoardName: entry.BoardName,
			Title:     entry.Title,
			CardID:    entry.CardID,
		})
	}
	if len(items) == 0 {
		return nil
	}
	summary, ok := services.From(ctx).Mail.Digest(mails.ActivityDigest{To: j.Email, Items: items})
	if !ok {
		return errors.New("activity digest: this deployment has no Loops design for it")
	}

	delivery := mail.Use(mailer.Name).To(mail.Addr(j.Email))
	email, err := delivery.Render(ctx, summary)
	if err != nil {
		return err
	}
	email.ID = j.SendingID

	// As with one activity, only the accepted delivery is logged.
	started := time.Now()
	err = delivery.SendEmail(ctx, email)
	if err != nil {
		return err
	}
	slog.InfoContext(ctx, "activity digest sent",
		"items", len(items), "sending", j.SendingID, "milliseconds", time.Since(started).Milliseconds())

	return nil
}
