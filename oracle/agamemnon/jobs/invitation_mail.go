package jobs

import (
	"context"
	"errors"
	"log/slog"
	"time"

	"app/mailer"
	"app/mails"
	"app/services"
	"go.laravel.com/db"
	"go.laravel.com/mail"
	"go.laravel.com/queue"
)

// InvitationMail delivers one reserved invitation email and records what the
// provider said, which is how the guest list knows to stop showing progress.
//
// Attempt is the invitation_mail row. It doubles as the provider's idempotency
// key, so a retry after a timeout cannot send a second email to the same
// person.
type InvitationMail struct {
	Attempt string `json:"attempt"`
	// Kind is KindOrganization or KindBoard.
	Kind string `json:"kind"`
	// InvitationID is what the link in the email names.
	InvitationID     string    `json:"invitationId"`
	Email            string    `json:"email"`
	InviterName      string    `json:"inviterName"`
	OrganizationName string    `json:"organizationName"`
	BoardName        string    `json:"boardName"`
	Role             string    `json:"role"`
	ExpiresAt        time.Time `json:"expiresAt"`
}

// JobName names the job in the stored job payload and in worker logs.
func (InvitationMail) JobName() string { return "invitation.mail" }

// JobOptions retries twice: a provider that was briefly unreachable is worth
// another attempt, and the idempotency key keeps a retry from duplicating a
// send that actually landed.
func (InvitationMail) JobOptions() queue.Options {
	return queue.Options{Tries: 3, Backoff: []time.Duration{5 * time.Second, time.Minute}}
}

// Handle renders the email, sends it, and records the outcome.
func (j InvitationMail) Handle(ctx context.Context) error {
	settings := services.From(ctx).Mail
	var mailable mail.Mailable
	var ok bool
	switch j.Kind {
	case KindOrganization:
		var message mails.OrganizationInvitation
		message, ok = settings.OrganizationInvitation(mails.OrganizationInvitation{
			To:               j.Email,
			ID:               j.InvitationID,
			InviterName:      j.InviterName,
			OrganizationName: j.OrganizationName,
			Role:             j.Role,
			ExpiresAt:        j.ExpiresAt,
		})
		mailable = message
	case KindBoard:
		var message mails.BoardInvitation
		message, ok = settings.BoardInvitation(mails.BoardInvitation{
			To:               j.Email,
			ID:               j.InvitationID,
			InviterName:      j.InviterName,
			OrganizationName: j.OrganizationName,
			BoardName:        j.BoardName,
			Role:             j.Role,
			ExpiresAt:        j.ExpiresAt,
		})
		mailable = message
	default:
		return j.record(ctx, "failed", errors.New("invitation mail: unknown invitation kind"))
	}
	if !ok {
		return j.record(ctx, "failed", errors.New("invitation mail: this deployment has no Loops design for it"))
	}

	delivery := mail.Use(mailer.Name).To(mail.Addr(j.Email))
	email, err := delivery.Render(ctx, mailable)
	if err != nil {
		return j.record(ctx, "failed", err)
	}
	// Keep the reservation's identifier so a retried job repeats the same
	// idempotency key instead of asking the provider for a second email.
	email.ID = j.Attempt

	// The worker logs a failure itself, so only a delivery the provider
	// accepted is logged here. The address stays out of the line.
	started := time.Now()
	if err := delivery.SendEmail(ctx, email); err != nil {
		return j.record(ctx, "failed", err)
	}
	slog.InfoContext(ctx, "invitation email sent",
		"kind", j.Kind, "invitation", j.InvitationID, "milliseconds", time.Since(started).Milliseconds())

	return j.record(ctx, "sent", nil)
}

// record writes the attempt's outcome. A failure to record must not hide the
// delivery error, so the delivery error wins.
func (j InvitationMail) record(ctx context.Context, status string, delivery error) error {
	_, err := db.Exec(ctx, "UPDATE invitation_mail SET status=? WHERE id=?", status, j.Attempt)
	if delivery != nil {
		return delivery
	}

	return err
}

// The invitation kinds the job delivers.
const (
	// KindOrganization asks someone to join a team.
	KindOrganization = "organization"
	// KindBoard shares one board with a guest.
	KindBoard = "board"
)
