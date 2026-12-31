package notifications

import (
	"context"
	"go.laravel.com/date"

	"app/models"
	"app/notices"
	"app/policies"
	"app/services"

	"go.laravel.com/auth"
	"go.laravel.com/db"
	"go.laravel.com/routing"
	"go.laravel.com/str"
	"go.laravel.com/web"
)

// consentVersion is the version of the consent wording the settings screen
// showed when the person turned an email on. A stored consent names the version
// it agreed to, so changing the wording asks everyone again.
const consentVersion = 1

// emailCategories maps a switch to the kinds of activity it covers, so turning
// one off can withdraw the digests already queued for it.
var emailCategories = map[string][]notices.Kind{
	"assignmentEmail": {notices.Board, notices.Card},
	"mentionEmail":    {notices.Description, notices.Comment, notices.Reply, notices.Chat},
}

type boardOption struct {
	ID              string `json:"id"`
	Title           string `json:"title"`
	MuteAssignments bool   `json:"muteAssignments"`
	MuteEmails      bool   `json:"muteEmails"`
}

// preferences is a person's stored notification settings, with the defaults a
// new account sees.
type preferences struct {
	AssignmentsInApp bool    `json:"assignmentsInApp"`
	AssignmentEmail  bool    `json:"assignmentEmail"`
	MentionEmail     bool    `json:"mentionEmail"`
	DigestZone       *string `json:"digestZone"`
}

func Settings(r *web.Request) *web.Response {
	var options []boardOption
	var stored preferences
	err := db.Transaction(r, func(ctx context.Context) error {
		me, err := current(ctx, r)
		if err != nil {
			return err
		}
		stored, err = read(ctx, me.UserID)
		if err != nil {
			return err
		}
		options, err = db.Select[boardOption](ctx, `SELECT b.id,b.title,coalesce(s.mute_assignments,0) AS mute_assignments,coalesce(s.mute_emails,0) AS mute_emails
    FROM boards b LEFT JOIN board_notification_settings s ON s.board_id=b.id AND s.member_id=?
    WHERE b.organization_id=? ORDER BY b.title COLLATE NOCASE,b.id`, me.ID, me.OrganizationID)

		return err
	})
	if err != nil {
		return web.Fail(err)
	}
	settings := services.From(r).Mail

	return web.JSON(map[string]any{
		"preferences": map[string]bool{
			"assignmentsInApp": stored.AssignmentsInApp,
			"assignmentEmail":  stored.AssignmentEmail,
			"mentionEmail":     stored.MentionEmail,
		},
		"emailVerified":   models.CurrentUser(r).EmailVerifiedAt != nil,
		"available":       settings.Available(),
		"digestZone":      stored.DigestZone,
		"digestAvailable": settings.DigestAvailable(),
		"boardOptions":    options,
	})
}

// read returns a person's preferences, with a row created on first read so the
// defaults are the stored values rather than a client-side guess.
func read(ctx context.Context, user string) (preferences, error) {
	row, err := db.SelectOne[preferences](ctx, `SELECT assignments_in_app,assignment_email,mention_email,digest_zone
    FROM notification_preferences WHERE user_id=?`, user)
	if db.IsNotFound(err) {
		return preferences{AssignmentsInApp: true}, nil
	}

	return row, err
}

// preferenceInput is one switch the settings screen saves.
type preferenceInput struct {
	Key     string `json:"key"`
	Enabled *bool  `json:"enabled"`
	// ConfirmedVersion is the consent wording the person agreed to when they
	// turned an email on.
	ConfirmedVersion *int `json:"confirmedVersion"`
}

func Preference(r *web.Request) *web.Response {
	input, err := r.JSON[preferenceInput]()
	if err != nil || input.Enabled == nil {
		return web.Abort(400)
	}
	me, err := current(r, r)
	if err != nil {
		return web.Fail(err)
	}
	switch input.Key {
	case "assignmentsInApp":
		_, err = db.Exec(r, `INSERT INTO notification_preferences(id,user_id,assignments_in_app) VALUES(?,?,?)
    ON CONFLICT(user_id) DO UPDATE SET assignments_in_app=excluded.assignments_in_app`, str.ULID(), me.UserID, *input.Enabled)
		if err != nil {
			return web.Fail(err)
		}
	case "assignmentEmail", "mentionEmail":
		if !validEmailCategory(input) {
			return web.Abort(400)
		}
		if err := save(r, me, input.Key, *input.Enabled); err != nil {
			return web.Fail(err)
		}
	default:
		return web.Abort(400)
	}

	return web.NoContent()
}

// validEmailCategory reports whether an email switch can be saved. Turning one
// on needs the current consent, so an email address can never be subscribed by
// a request that skipped the screen.
func validEmailCategory(input preferenceInput) bool {
	return !*input.Enabled || (input.ConfirmedVersion != nil && *input.ConfirmedVersion == consentVersion)
}

// save writes an email switch, withdraws the digests it no longer covers, and
// records the consent either way.
func save(ctx context.Context, me models.Membership, key string, enabled bool) error {
	return db.Transaction(ctx, func(tx context.Context) error {
		column := "assignment_email"
		if key == "mentionEmail" {
			column = "mention_email"
		}
		if _, err := db.Exec(tx, `INSERT INTO notification_preferences(id,user_id,`+column+`) VALUES(?,?,?)
    ON CONFLICT(user_id) DO UPDATE SET `+column+`=excluded.`+column, str.ULID(), me.UserID, enabled); err != nil {
			return err
		}
		if !enabled {
			// The person no longer wants this category, so queued digests
			// for it must not arrive tomorrow morning.
			if _, err := db.Exec(tx, `DELETE FROM activity_mail WHERE kind IN (SELECT value FROM json_each(?))
      AND recipient_id IN (SELECT id FROM memberships WHERE user_id=?)`,
				db.JSON[[]string]{V: kindsOf(key)}, me.UserID); err != nil {
				return err
			}
		}
		_, err := db.Exec(tx, `INSERT INTO email_consents(user_id,category,enabled,version,created_at) VALUES(?,?,?,?,?)`,
			me.UserID, key, enabled, consentVersion, date.Now(tx).UnixMilli())

		return err
	})
}

func kindsOf(key string) []string {
	kinds := emailCategories[key]
	names := make([]string, len(kinds))
	for i, kind := range kinds {
		names[i] = string(kind)
	}

	return names
}

func Digest(r *web.Request) *web.Response {
	data, err := r.JSON[struct {
		Zone *string `json:"zone"`
	}]()
	if err != nil {
		return web.Fail(err)
	}
	me, err := current(r, r)
	if err != nil {
		return web.Fail(err)
	}
	if data.Zone != nil {
		if !services.From(r).Mail.DigestAvailable() {
			return web.JSON(map[string]string{"error": "Digest delivery is unavailable."}).WithStatus(503)
		}
		if _, ok := notices.NextDigest(date.Now(r), *data.Zone); !ok {
			return web.Abort(400)
		}
	}
	_, err = db.Exec(r, `INSERT INTO notification_preferences(id,user_id,digest_zone) VALUES(?,?,?)
    ON CONFLICT(user_id) DO UPDATE SET digest_zone=excluded.digest_zone`, str.ULID(), me.UserID, data.Zone)
	if err != nil {
		return web.Fail(err)
	}

	return web.NoContent()
}

func Board(r *web.Request) *web.Response {
	type preference struct {
		BoardID     string `json:"boardId"`
		Assignments *bool  `json:"muteAssignments"`
		Emails      *bool  `json:"muteEmails"`
	}
	input, err := r.JSON[preference]()
	if err != nil || !routing.ULID(input.BoardID) || input.Assignments == nil || input.Emails == nil {
		return web.Abort(400)
	}
	err = db.Transaction(r, func(ctx context.Context) error {
		me, err := current(ctx, r)
		if err != nil {
			return err
		}
		org, err := db.SelectOne[string](ctx, "SELECT organization_id FROM boards WHERE id=?", input.BoardID)
		if err != nil {
			return err
		}
		if err := auth.Authorize(ctx, policies.ViewBoard(me, org)); err != nil {
			return err
		}
		if !*input.Assignments && !*input.Emails {
			_, err = db.Exec(ctx, "DELETE FROM board_notification_settings WHERE member_id=? AND board_id=?", me.ID, input.BoardID)

			return err
		}
		if _, err = db.Exec(ctx, `INSERT INTO board_notification_settings(id,member_id,board_id,mute_assignments,mute_emails)
     VALUES(?,?,?,?,?) ON CONFLICT(member_id,board_id) DO UPDATE SET mute_assignments=excluded.mute_assignments,mute_emails=excluded.mute_emails`,
			str.ULID(), me.ID, input.BoardID, *input.Assignments, *input.Emails); err != nil {
			return err
		}
		if *input.Emails {
			// Muting email on this board withdraws the digests this board
			// already queued for the person.
			if _, err = db.Exec(ctx, "DELETE FROM activity_mail WHERE board_id=? AND recipient_id=?", input.BoardID, me.ID); err != nil {
				return err
			}
		}

		return nil
	})
	if err != nil {
		return web.Fail(err)
	}

	return web.NoContent()
}
