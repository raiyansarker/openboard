package commands

import (
	"context"
	"strconv"

	"app/jobs"
	"app/services"

	"go.laravel.com/console"
	"go.laravel.com/date"
	"go.laravel.com/db"
	"go.laravel.com/queue"
	"go.laravel.com/str"
)

// Digests sends the daily summary to everyone who chose a digest timezone.
//
// Rows leave activity_mail before the provider is contacted, so two overlapping
// runs cannot send the same activity twice. A run sends at most groupLimit
// summaries and leaves the rest for the next minute.
type Digests struct{}

func (*Digests) Name() string { return "digests:send" }

func (*Digests) Description() string {
	return "Send the daily activity digests that are due"
}

// groupLimit bounds one run, so a backlog drains over several minutes instead
// of in one unbounded burst.
const groupLimit = 25

func (*Digests) Run(ctx context.Context, c *console.Console) error {
	if !services.From(ctx).Mail.DigestAvailable() {
		return nil
	}
	due, err := db.Select[dueGroup](ctx, `SELECT DISTINCT recipient_id AS recipient,digest_at AS "at"
        FROM activity_mail WHERE digest_at<=? ORDER BY digest_at LIMIT ?`, date.Now(ctx).UnixMilli(), groupLimit)
	if err != nil {
		return err
	}
	sent := 0
	for _, group := range due {
		queued, err := send(ctx, group)
		if err != nil {
			return err
		}
		if queued {
			sent++
		}
	}
	if sent > 0 {
		c.Line("Queued " + strconv.Itoa(sent) + " digests.")
	}

	return nil
}

type dueGroup struct {
	Recipient string `json:"recipient"`
	At        int64  `json:"at"`
}

// pending is one queued activity with what the email displays about it.
type pending struct {
	ID         string  `json:"id"`
	ActorName  string  `json:"actorName"`
	Kind       string  `json:"kind"`
	BoardID    string  `json:"boardId"`
	BoardName  string  `json:"boardName"`
	CardID     *string `json:"cardId"`
	CardTitle  *string `json:"cardTitle"`
	Email      string  `json:"email"`
	Verified   bool    `json:"verified"`
	MuteEmails bool    `json:"muteEmails"`
}

// send consumes one group and queues its summary, reporting whether it queued
// anything.
func send(ctx context.Context, group dueGroup) (queued bool, err error) {
	err = db.Transaction(ctx, func(tx context.Context) error {
		rows, err := db.Select[pending](tx, `SELECT a.id,a.actor_name,a.kind,a.board_id,b.title AS board_name,
            a.card_id,c.title AS card_title,u.email,u.email_verified_at IS NOT NULL AS verified,
            coalesce(s.mute_emails,0) AS mute_emails
        FROM activity_mail a
        JOIN memberships m ON m.id=a.recipient_id
        JOIN users u ON u.id=m.user_id
        JOIN boards b ON b.id=a.board_id
        LEFT JOIN cards c ON c.id=a.card_id
        LEFT JOIN board_notification_settings s ON s.board_id=a.board_id AND s.member_id=a.recipient_id
        WHERE a.recipient_id=? AND a.digest_at=? ORDER BY a.created_at,a.id`, group.Recipient, group.At)
		if err != nil {
			return err
		}
		// Take the rows before contacting the provider: whatever this run
		// sends is exactly what it removed, so nothing can be mailed twice.
		consumed, err := db.Select[string](tx, `DELETE FROM activity_mail WHERE recipient_id=? AND digest_at=? RETURNING id`,
			group.Recipient, group.At)
		if err != nil {
			return err
		}
		included := make(map[string]bool, len(consumed))
		for _, id := range consumed {
			included[id] = true
		}
		var email string
		items := make([]jobs.ActivityDigestEntry, 0, len(rows))
		for _, row := range rows {
			// Muting a board or turning the switch off after queueing
			// withdraws the row; a row removed while this run read it
			// must not be sent.
			if !included[row.ID] || row.MuteEmails || !row.Verified || row.Email == "" {
				continue
			}
			email = row.Email
			title := row.BoardName
			if row.CardTitle != nil {
				title = *row.CardTitle
			}
			items = append(items, jobs.ActivityDigestEntry{
				ActorName: row.ActorName,
				Kind:      row.Kind,
				BoardID:   row.BoardID,
				BoardName: row.BoardName,
				Title:     title,
				CardID:    row.CardID,
			})
		}
		if len(items) == 0 {
			return nil
		}
		if _, err := queue.Dispatch(tx, jobs.ActivityDigest{SendingID: str.ULID(), Email: email, Items: items}); err != nil {
			return err
		}
		queued = true

		return nil
	})

	return queued, err
}
