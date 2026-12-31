package policies

import (
	"context"

	"app/models"
	"go.laravel.com/auth"
)

// A Permission names one board write. Every command the write endpoint accepts
// has an entry in grant, so an action nobody granted is denied rather than
// allowed by omission. Comment removal is deliberately absent because it
// depends on who wrote the comment, not on the caller's role.
type Permission string

const (
	BoardRename          Permission = "board.rename"
	BoardDesign          Permission = "board.design"
	BoardAssign          Permission = "board.assign"
	BoardCover           Permission = "board.cover"
	BoardCoverRemove     Permission = "board.cover.remove"
	BoardPublish         Permission = "board.publish"
	BoardDelete          Permission = "board.delete"
	ListCreate           Permission = "list.create"
	ListUpdate           Permission = "list.update"
	ListMove             Permission = "list.move"
	ListDelete           Permission = "list.delete"
	CardCreate           Permission = "card.create"
	CardUpdate           Permission = "card.update"
	CardMove             Permission = "card.move"
	ListArchiveCompleted Permission = "list.archive-completed"
	CardArchive          Permission = "card.archive"
	CardRestore          Permission = "card.restore"
	CardsUndoArchive     Permission = "cards.undo-archive"
	CardsRestoreAll      Permission = "cards.restore-all"
	CardDelete           Permission = "card.delete"
	CommentCreate        Permission = "comment.create"
	CommentReact         Permission = "comment.react"

	// Organization vocabulary. These names match the ones the client already
	// uses, so a role and a permission mean the same thing on both sides.
	OrganizationUpdate   Permission = "organization.update"
	MemberUpdate         Permission = "member.update"
	MemberDelete         Permission = "member.delete"
	MemberGrantOwnership Permission = "member.grantOwnership"
	InvitationView       Permission = "invitation.view"
	InvitationCreate     Permission = "invitation.create"
	InvitationCancel     Permission = "invitation.cancel"
)

// grant records the least privileged role each permission requires. Membership
// is ranked, so an owner inherits every admin and member grant.
var grant = map[Permission]models.Role{
	BoardRename:          models.Member,
	BoardDesign:          models.Member,
	BoardAssign:          models.Member,
	BoardCover:           models.Member,
	BoardCoverRemove:     models.Member,
	BoardPublish:         models.Admin,
	BoardDelete:          models.Admin,
	ListCreate:           models.Member,
	ListUpdate:           models.Member,
	ListMove:             models.Member,
	ListDelete:           models.Admin,
	CardCreate:           models.Member,
	CardUpdate:           models.Member,
	CardMove:             models.Member,
	CardDelete:           models.Member,
	ListArchiveCompleted: models.Member,
	CardArchive:          models.Member,
	CardRestore:          models.Member,
	CardsUndoArchive:     models.Member,
	CardsRestoreAll:      models.Member,
	CommentCreate:        models.Member,
	CommentReact:         models.Member,

	OrganizationUpdate:   models.Admin,
	MemberUpdate:         models.Admin,
	MemberDelete:         models.Admin,
	MemberGrantOwnership: models.Owner,
	InvitationView:       models.Admin,
	InvitationCreate:     models.Admin,
	InvitationCancel:     models.Admin,
}

func rank(role models.Role) int {
	switch role {
	case models.Owner:
		return 3
	case models.Admin:
		return 2
	case models.Member:
		return 1
	}
	return 0
}

// Can reports whether a role holds a permission. An unknown role or a
// permission with no grant is denied.
func Can(role models.Role, permission Permission) bool {
	least, ok := grant[permission]
	return ok && rank(role) >= rank(least)
}

// authorize turns a refused permission into the message that names the role it
// needed. Callers must still verify the tenant boundary first.
func authorize(role models.Role, permission Permission) error {
	if Can(role, permission) {
		return nil
	}
	if least, ok := grant[permission]; ok && least == models.Owner {
		return auth.Deny("Only owners can perform this action.")
	}
	return auth.Deny("Only owners and admins can perform this action.")
}

// Granted lists every permission and the role it requires, so callers and tests
// can enumerate the vocabulary instead of restating it.
func Granted() map[Permission]models.Role {
	all := make(map[Permission]models.Role, len(grant))
	for permission, least := range grant {
		all[permission] = least
	}
	return all
}

type Permissions map[string]bool

// Evaluate computes display hints only. A mutation always authorizes
// independently against the records read inside its transaction.
func Evaluate(ctx context.Context, user *models.User, abilities map[string]auth.Ability[models.User]) (Permissions, error) {
	can := make(Permissions, len(abilities))
	for name, ability := range abilities {
		allowed, err := auth.Allows(ctx, user, ability)
		if err != nil {
			return nil, err
		}
		can[name] = allowed
	}
	return can, nil
}
