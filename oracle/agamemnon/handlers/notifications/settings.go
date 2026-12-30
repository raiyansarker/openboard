package notifications

import (
	"app/models"
	"app/policies"
	"context"
	"go.laravel.com/auth"
	"go.laravel.com/db"
	"go.laravel.com/routing"
	"go.laravel.com/str"
	"go.laravel.com/web"
	"strings"
)

type boardOption struct {
	ID              string `json:"id"`
	Title           string `json:"title"`
	MuteAssignments bool   `json:"muteAssignments"`
	MuteEmails      bool   `json:"muteEmails"`
}

func Settings(r *web.Request) *web.Response {
	var options []boardOption
	var assignments bool
	err := db.Transaction(r, func(ctx context.Context) error {
		me, err := current(ctx, r)
		if err != nil {
			return err
		}
		assignments, err = db.SelectOne[bool](ctx, `SELECT coalesce((SELECT assignments_in_app FROM notification_preferences WHERE user_id=?),1)`, me.UserID)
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
	return web.JSON(map[string]any{
		"preferences":   map[string]bool{"assignmentsInApp": assignments, "assignmentEmail": false, "mentionEmail": false},
		"emailVerified": models.CurrentUser(r).EmailVerifiedAt != nil, "available": false,
		"digestZone": nil, "digestAvailable": false, "boardOptions": options,
	})
}

func Preference(r *web.Request) *web.Response {
	type option struct {
		Key     string `json:"key"`
		Enabled *bool  `json:"enabled"`
	}
	input, err := r.JSON[option]()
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
		if *input.Enabled {
			return mailUnavailable()
		}
	default:
		return web.Abort(400)
	}
	return web.NoContent()
}

func mailUnavailable() *web.Response {
	return web.JSON(map[string]string{"error": "Email notifications are unavailable."}).WithStatus(503)
}

func Digest(r *web.Request) *web.Response {
	data, err := r.JSON[struct {
		Zone *string `json:"zone"`
	}]()
	if err != nil {
		return web.Fail(err)
	}
	if _, err := current(r, r); err != nil {
		return web.Fail(err)
	}
	if data.Zone != nil {
		return mailUnavailable()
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
	id := strings.ToLower(input.BoardID)
	err = db.Transaction(r, func(ctx context.Context) error {
		me, err := current(ctx, r)
		if err != nil {
			return err
		}
		org, err := db.SelectOne[string](ctx, "SELECT organization_id FROM boards WHERE id=?", id)
		if err != nil {
			return err
		}
		if err := auth.Authorize(ctx, policies.ViewBoard(me, org)); err != nil {
			return err
		}
		if !*input.Assignments && !*input.Emails {
			_, err = db.Exec(ctx, "DELETE FROM board_notification_settings WHERE member_id=? AND board_id=?", me.ID, id)
		} else {
			_, err = db.Exec(ctx, `INSERT INTO board_notification_settings(id,member_id,board_id,mute_assignments,mute_emails)
     VALUES(?,?,?,?,?) ON CONFLICT(member_id,board_id) DO UPDATE SET mute_assignments=excluded.mute_assignments,mute_emails=excluded.mute_emails`,
				str.ULID(), me.ID, id, *input.Assignments, *input.Emails)
		}
		return err
	})
	if err != nil {
		return web.Fail(err)
	}
	return web.NoContent()
}
