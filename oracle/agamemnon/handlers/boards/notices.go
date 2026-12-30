package boards

import (
	"context"
	"slices"

	"app/models"
	"go.laravel.com/date"
	"go.laravel.com/db"
	"go.laravel.com/str"
)

// Notification rows share the board transaction. The inbox is polled, so a
// write only has to commit its rows; nothing is pushed to another reader.
type inboxes struct{}

type activity struct {
	board, actor, name, kind string
	card, comment            *string
	recipients               []string
}

func (targets inboxes) record(ctx context.Context, a activity) error {
	if len(a.recipients) == 0 || a.actor == "" {
		return nil
	}
	members, err := db.Select[string](ctx, `SELECT m.id FROM memberships m
    JOIN boards b ON b.organization_id=m.organization_id
    LEFT JOIN notification_preferences p ON p.user_id=m.user_id
    LEFT JOIN board_notification_settings s ON s.board_id=b.id AND s.member_id=m.id
    WHERE b.id=? AND m.id<>? AND m.id IN (SELECT value FROM json_each(?))
    AND (? OR (coalesce(p.assignments_in_app,1) AND NOT coalesce(s.mute_assignments,0)))`,
		a.board, a.actor, db.JSON[[]string]{V: a.recipients}, a.kind != "board" && a.kind != "card")
	if err != nil {
		return err
	}
	now := date.Now(ctx).UnixMilli()
	for _, id := range members {
		_, err = db.Exec(ctx, `INSERT INTO notifications(id,recipient_id,board_id,card_id,comment_id,actor_name,kind,created_at)
    VALUES(?,?,?,?,?,?,?,?)`, str.ULID(), id, a.board, a.card, a.comment, a.name, a.kind, now)
		if err != nil {
			return err
		}
	}
	return nil
}

func (targets inboxes) assigned(ctx context.Context, board Board, card *string, prior, next *string) error {
	if next == nil || (prior != nil && *prior == *next) {
		return nil
	}
	kind := "board"
	if card != nil {
		kind = "card"
	}
	return targets.record(ctx, activity{board: board.ID, actor: board.MemberID, name: displayName(models.CurrentUser(ctx)), kind: kind, card: card, recipients: []string{*next}})
}

func (targets inboxes) cardSaved(ctx context.Context, board Board, previous, card Card) error {
	if err := targets.assigned(ctx, board, &card.ID, previous.AssigneeID, card.AssigneeID); err != nil {
		return err
	}
	if card.DescriptionDoc == nil || previous.DescriptionDoc == card.DescriptionDoc {
		return nil
	}
	var known []string
	if previous.DescriptionDoc != nil {
		known = previous.DescriptionDoc.V.mentions()
	}
	recipients := slices.DeleteFunc(card.DescriptionDoc.V.mentions(), func(id string) bool { return slices.Contains(known, id) })
	return targets.record(ctx, activity{board: board.ID, actor: board.MemberID, name: displayName(models.CurrentUser(ctx)), kind: "description", card: &card.ID, recipients: recipients})
}
