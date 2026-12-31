// Package invites reserves and dispatches the email that carries an invitation.
//
// A reservation is one row in invitation_mail, written before the provider is
// contacted. It exists so that recreating or resending an invitation cannot
// bypass the per-recipient cooldown or the sender's hourly budget, and so the
// guest list can show what happened to the last attempt.
package invites

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"strings"
	"time"

	"app/jobs"
	"app/services"
	"go.laravel.com/date"
	"go.laravel.com/db"
	"go.laravel.com/queue"
	"go.laravel.com/str"
)

// Kind names the sort of invitation an email carries.
type Kind string

// The two invitation emails.
const (
	// Organization asks someone to join a team.
	Organization Kind = "organization"
	// Board shares one board with a guest.
	Board Kind = "board"
)

// State is the outcome the guest list shows for the last attempt.
type State string

// The states stored in invitation_mail.status.
const (
	// Queued means the job is waiting for a worker.
	Queued State = "queued"
	// Sent means the provider accepted the email.
	Sent State = "sent"
	// Failed means the provider refused it, or the attempt could not be
	// recorded.
	Failed State = "failed"
	// Disabled means this deployment has no Loops design to send, so nothing
	// was attempted. The invitation stays usable through its link.
	Disabled State = "disabled"
	// Limited means the recipient or the sender is over the delivery budget,
	// so nothing was sent this time.
	Limited State = "limited"
	// Unknown means a queued row outlived its delivery window, so nothing
	// will report on it.
	Unknown State = "unknown"
)

// Invitation is everything the email needs about the invitation it carries.
type Invitation struct {
	Kind     Kind
	ID       string
	Email    string
	SenderID string

	InviterName      string
	OrganizationName string
	BoardName        string
	Role             string
	ExpiresAt        time.Time
}

// The delivery budget.
const (
	// cooldown stops a second email to the same address arriving because a
	// manager revoked and recreated an invitation seconds later.
	cooldown = 60 * time.Second
	// recipientLimit is how many emails one address may receive in the
	// retention window.
	recipientLimit = 10
	// senderLimit is how many emails one sender may send per hour, so a
	// manager cannot use invitations to send bulk mail.
	senderLimit = 50
	// Retention is how long an attempt stays countable and visible.
	Retention = 24 * time.Hour
	// Window is how long a queued row stays believable. Past it, no worker is
	// going to report back, so the guest list stops claiming progress.
	Window = 35 * time.Second
)

// reserve writes the attempt row, reporting whether the budget allowed it. One
// statement makes the check and the write atomic, so two requests cannot both
// win the last unit of budget.
func reserve(ctx context.Context, invitation Invitation, attempt string, now time.Time) (bool, error) {
	digest := sha256.Sum256([]byte(strings.ToLower(strings.TrimSpace(invitation.Email))))
	result, err := db.Exec(ctx, `INSERT INTO invitation_mail(id,invitation_id,sender_id,recipient_hash,queued_at,status)
        SELECT ?1,?2,?3,?4,?5,'queued'
        WHERE NOT EXISTS (SELECT 1 FROM invitation_mail WHERE recipient_hash=?4 AND queued_at>?6)
        AND (SELECT count(*) FROM invitation_mail WHERE recipient_hash=?4 AND queued_at>?7)<?8
        AND (SELECT count(*) FROM invitation_mail WHERE sender_id=?3 AND queued_at>?9)<?10`,
		attempt, invitation.ID, invitation.SenderID, hex.EncodeToString(digest[:]), now.UnixMilli(),
		now.Add(-cooldown).UnixMilli(),
		now.Add(-Retention).UnixMilli(), recipientLimit,
		now.Add(-time.Hour).UnixMilli(), senderLimit)
	if err != nil {
		return false, err
	}
	rows, err := result.RowsAffected()

	return rows == 1, err
}

// configured reports whether the deployment can send this kind of invitation.
func configured(settings *services.Services, kind Kind) bool {
	switch kind {
	case Organization:
		return settings.Mail.OrganizationConfigured()
	case Board:
		return settings.Mail.BoardConfigured()
	}

	return false
}

// Queue reserves one delivery and dispatches it. It reports the state the guest
// list should show and never fails the request that created the invitation: a
// valid invitation stays usable through the invitation inbox and a copied link
// when email is off, over budget, or broken.
func Queue(ctx context.Context, invitation Invitation) State {
	settings := services.From(ctx)
	if settings == nil || !configured(settings, invitation.Kind) {
		return Disabled
	}
	now := date.Now(ctx)
	if _, err := db.Exec(ctx, "DELETE FROM invitation_mail WHERE queued_at<=?", now.Add(-Retention).UnixMilli()); err != nil {
		return Failed
	}
	attempt := str.ULID()
	fits, err := reserve(ctx, invitation, attempt, now)
	if err != nil {
		return Failed
	}
	if !fits {
		return Limited
	}
	job := jobs.InvitationMail{
		Attempt:          attempt,
		Kind:             string(invitation.Kind),
		InvitationID:     invitation.ID,
		Email:            invitation.Email,
		InviterName:      invitation.InviterName,
		OrganizationName: invitation.OrganizationName,
		BoardName:        invitation.BoardName,
		Role:             invitation.Role,
		ExpiresAt:        invitation.ExpiresAt,
	}
	if _, err := queue.Dispatch(ctx, job); err != nil {
		_, _ = db.Exec(ctx, "UPDATE invitation_mail SET status='failed' WHERE id=?", attempt)

		return Failed
	}

	return Queued
}

// Latest reads the state to show for an invitation, or nil when nothing was
// attempted in the retention window. A caller passes the SQL that names the
// invitation column, so one function serves both invitation tables.
func Latest(ctx context.Context, reference string, id string) (State, error) {
	now := date.Now(ctx)
	var status string
	err := db.SelectOneInto(ctx, &status, `SELECT CASE WHEN status='queued' AND queued_at<? THEN 'unknown' ELSE status END
        FROM invitation_mail WHERE `+reference+`=? AND queued_at>?
        ORDER BY queued_at DESC LIMIT 1`, now.Add(-Window).UnixMilli(), id, now.Add(-Retention).UnixMilli())
	if db.IsNotFound(err) {
		return "", nil
	}
	if err != nil {
		return "", err
	}

	return State(status), nil
}
